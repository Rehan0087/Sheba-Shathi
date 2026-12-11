"use client";
/* Async query hydration intentionally seeds editable local form state. */
/* eslint-disable react-hooks/set-state-in-effect */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  BrainCircuit,
  Check,
  ChevronRight,
  Clock3,
  FileImage,
  FileText,
  History,
  Loader2,
  Paperclip,
  Send,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { AiBadge, AiDisclaimer } from "@/components/ai-badge";
import { LinkButton } from "@/components/link-button";
import { SeverityMeter } from "@/components/severity-spine";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  useAnalyzeReport,
  useConsultation,
  useConsultations,
  useCreatePrescription,
  useMessages,
  usePatientSummary,
  useRefreshInsight,
  useReports,
  useSendMessage,
  useUpdateConsultationStatus,
  useUploadReport,
} from "@/hooks/queries";
import { fill, formatBytes, formatDateTime, formatElapsed, formatRelative } from "@/lib/i18n";
import { useLocale, useT } from "@/lib/i18n/provider";
import {
  conflictsWithAllergies,
  emptyMedicine,
  FORMULARY,
  FREQUENCY_CODES,
  isNsaid,
  MEDICINE_FORMS,
} from "@/lib/medicines";
import { confidenceBand, consultationTone } from "@/lib/status";
import { useCurrentUser } from "@/store/session";
import type {
  ConsultationView,
  MedicalReport,
  Medicine,
  MedicineForm,
  PatientSummary,
  ReportKind,
  SuggestedMedicine,
} from "@/lib/types";

const REPORT_KINDS: ReportKind[] = ["xray", "ct", "mri", "ultrasound", "blood", "ecg", "other"];
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "application/pdf"];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const FORMULARY_NAMES = [...new Set(FORMULARY.map((entry) => entry.name))];

const selectClass = "h-8 w-full rounded-lg border border-border bg-background px-2 text-sm";

export default function ConsultationDetailPage() {
  const t = useT();
  const { locale } = useLocale();
  const user = useCurrentUser();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const { data: consultation, isLoading } = useConsultation(id);
  const { data: messages } = useMessages(
    id,
    consultation?.status === "active" || consultation?.status === "accepted",
  );
  const { data: reports } = useReports(id);
  const isDoctor = user?.role === "doctor";
  const patientSummary = usePatientSummary(isDoctor ? consultation?.patient.id : undefined);
  const send = useSendMessage(id);
  const status = useUpdateConsultationStatus(id);
  const refreshInsight = useRefreshInsight(id);
  const analyze = useAnalyzeReport(id);
  const uploadReport = useUploadReport(id);
  const createPrescription = useCreatePrescription(id);

  const [body, setBody] = useState("");
  const [showOverlay, setShowOverlay] = useState(true);
  const [showComposer, setShowComposer] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [advice, setAdvice] = useState<string[]>([""]);
  const [tests, setTests] = useState<string[]>([""]);
  const [followUp, setFollowUp] = useState("");
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.items.length]);
  useEffect(() => {
    if (consultation?.aiInsight && diagnosis === "") {
      setDiagnosis(consultation.aiInsight.differentials[0]?.condition ?? consultation.chiefComplaint);
    }
  }, [consultation, diagnosis]);

  const insightMedicines = consultation?.aiInsight?.suggestedMedicines ?? [];
  const sendMessage = () => {
    if (!body.trim()) return;
    send.mutate({ body: body.trim() }, { onSuccess: () => setBody("") });
  };

  const upload = (file: File, kind: ReportKind) => {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast.error(t.reports.wrongType);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(t.reports.tooLarge);
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      uploadReport.mutate({ kind, fileName: file.name, fileUrl: String(reader.result), sizeBytes: file.size });
    reader.readAsDataURL(file);
  };

  const issue = () => {
    if (!diagnosis.trim()) {
      toast.error(t.prescription.needDiagnosis);
      return;
    }
    const cleanMedicines = medicines
      .filter((medicine) => medicine.name.trim())
      .map((medicine) => ({ ...medicine, name: medicine.name.trim(), strength: medicine.strength.trim() }));
    const cleanAdvice = advice.map((line) => line.trim()).filter(Boolean);
    if (cleanMedicines.length === 0 && cleanAdvice.length === 0) {
      toast.error(t.prescription.needMedicine);
      return;
    }
    createPrescription.mutate(
      {
        diagnosis: diagnosis.trim(),
        medicines: cleanMedicines,
        advice: cleanAdvice,
        tests: tests.map((line) => line.trim()).filter(Boolean),
        followUpDays: followUp ? Number(followUp) : undefined,
      },
      {
        onSuccess: (prescription) => {
          toast.success(t.prescription.issued);
          router.push(`/prescriptions/${prescription.id}`);
        },
      },
    );
  };

  // The AI's rationale is for the doctor; it never travels into the prescription.
  const addSuggestion = (suggestion: SuggestedMedicine) => {
    const { rationale: _rationale, ...medicine } = suggestion;
    void _rationale;
    setMedicines((items) => (items.some((item) => item.name === medicine.name) ? items : [...items, medicine]));
  };

  const decline = () =>
    status.mutate(
      { status: "declined", declineReason: declineReason.trim() || t.consultations.declineReasonPlaceholder },
      {
        onSuccess: () => {
          setDeclineOpen(false);
          toast.success(t.consultations.declined);
        },
      },
    );

  if (isLoading) {
    return (
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="h-[640px] animate-pulse rounded-xl bg-muted" />
        <div className="h-[640px] animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }
  if (!consultation) {
    return (
      <div className="space-y-4">
        <h1 className="font-heading text-2xl font-semibold">{t.errors.notFound}</h1>
        <LinkButton href="/consultations">{t.common.back}</LinkButton>
      </div>
    );
  }

  const canChat = consultation.status === "active" || consultation.status === "accepted";
  const isClosed =
    consultation.status === "completed" ||
    consultation.status === "declined" ||
    consultation.status === "cancelled";
  const otherName = isDoctor ? consultation.patient.name : `Dr. ${consultation.doctor.name}`;
  const allergies = patientSummary.data?.allergies ?? [];
  const dengueSuspected = Boolean(
    consultation.aiInsight?.differentials.some((item) => item.condition.toLowerCase().includes("dengue")),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-2xl font-semibold">{otherName}</h1>
            <StatusBadge
              tone={consultationTone(consultation.status)}
              label={t.consultationStatus[consultation.status]}
            />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{consultation.chiefComplaint}</p>
          <div className="mt-2">
            <SeverityMeter severity={consultation.severity} />
          </div>
        </div>
        <div className="flex gap-2">
          {isDoctor && consultation.status === "requested" && (
            <>
              <Button onClick={() => status.mutate({ status: "active" })} disabled={status.isPending}>
                {status.isPending ? t.consultations.accepting : t.consultations.accept}
              </Button>
              <Button variant="outline" onClick={() => setDeclineOpen(true)}>
                {t.consultations.decline}
              </Button>
            </>
          )}
          {isDoctor && canChat && (
            <Button variant="outline" onClick={() => setShowComposer((value) => !value)}>
              <FileText className="size-4" />
              {t.consultations.endConsultation}
            </Button>
          )}
          {consultation.prescriptionId && (
            <LinkButton href={`/prescriptions/${consultation.prescriptionId}`} variant="outline">
              <FileText className="size-4" />
              {t.prescription.viewTitle}
            </LinkButton>
          )}
        </div>
      </div>

      {consultation.status === "requested" && !isDoctor && (
        <div className="flex items-center gap-2 rounded-xl border border-pending/30 bg-pending-soft px-4 py-3 text-sm text-pending">
          <Clock3 className="size-4 shrink-0" />
          {t.consultations.waitingForDoctor}
        </div>
      )}
      {consultation.status === "declined" && consultation.declineReason && (
        <div className="flex items-start gap-2 rounded-xl border border-border bg-muted px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {fill(t.consultations.declinedNotice, { reason: consultation.declineReason })}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <main className="space-y-5">
          <section className="flex min-h-[480px] flex-col rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div>
                <p className="font-medium">{t.consultations.title}</p>
                {consultation.startedAt && (
                  <p className="text-xs text-muted-foreground">
                    {fill(t.consultations.startedAt, { time: formatDateTime(consultation.startedAt, locale) })}
                  </p>
                )}
              </div>
              {consultation.startedAt && consultation.status === "active" && (
                <span className="font-mono text-xs text-live">{formatElapsed(consultation.startedAt)}</span>
              )}
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages?.items.map((message) => {
                if (message.authorRole === "system") {
                  const template = message.systemCode
                    ? t.systemMessage[message.systemCode as keyof typeof t.systemMessage]
                    : undefined;
                  return (
                    <div
                      key={message.id}
                      className="mx-auto max-w-md rounded-full bg-muted px-3 py-1.5 text-center text-xs text-muted-foreground"
                    >
                      {template ? fill(template, message.systemParams) : message.systemCode}
                    </div>
                  );
                }
                const mine = message.authorRole === (isDoctor ? "doctor" : "patient");
                return (
                  <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm ${
                        mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted"
                      }`}
                    >
                      <p className="mb-1 text-[0.68rem] font-medium opacity-70">{message.authorName}</p>
                      <p className="whitespace-pre-wrap leading-relaxed">{message.body}</p>
                      {message.attachments.map((attachment) => (
                        <a
                          key={attachment.id}
                          href={attachment.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 flex items-center gap-2 rounded-lg bg-background/20 px-2 py-1.5 text-xs underline"
                        >
                          <Paperclip className="size-3" />
                          {attachment.name}
                        </a>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div ref={threadEnd} />
            </div>
            {canChat ? (
              <div className="border-t border-border p-3">
                <div className="flex items-end gap-2">
                  <Textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendMessage();
                      }
                    }}
                    placeholder={t.consultations.chatPlaceholder}
                    rows={2}
                  />
                  <Button
                    size="icon"
                    aria-label={t.consultations.send}
                    disabled={!body.trim() || send.isPending}
                    onClick={sendMessage}
                  >
                    <Send className="size-4" />
                  </Button>
                </div>
              </div>
            ) : isClosed ? (
              <p className="border-t border-border px-4 py-3 text-center text-sm text-muted-foreground">
                {t.consultations.endedNotice}
              </p>
            ) : null}
          </section>

          <Reports
            reports={reports?.items ?? []}
            showOverlay={showOverlay}
            setShowOverlay={setShowOverlay}
            isDoctor={isDoctor}
            canUpload={!isClosed}
            uploading={uploadReport.isPending}
            onUpload={upload}
            onAnalyze={(reportId) => analyze.mutate(reportId)}
            analyzingId={analyze.isPending ? analyze.variables : undefined}
          />
        </main>

        <aside className="space-y-5">
          <PatientPanel consultation={consultation} summary={patientSummary.data} isDoctor={isDoctor} />
          {isDoctor && <HistoryPanel consultation={consultation} />}
          {isDoctor && (
            <InsightPanel
              consultation={consultation}
              refreshing={refreshInsight.isPending}
              onRefresh={() => refreshInsight.mutate()}
              onAdd={addSuggestion}
            />
          )}
          {isDoctor && showComposer && canChat && (
            <PrescriptionPanel
              diagnosis={diagnosis}
              setDiagnosis={setDiagnosis}
              medicines={medicines}
              setMedicines={setMedicines}
              advice={advice}
              setAdvice={setAdvice}
              tests={tests}
              setTests={setTests}
              followUp={followUp}
              setFollowUp={setFollowUp}
              onIssue={issue}
              issuing={createPrescription.isPending}
              suggestions={insightMedicines}
              onAdd={addSuggestion}
              allergies={allergies}
              dengueSuspected={dengueSuspected}
            />
          )}
        </aside>
      </div>

      <Dialog open={declineOpen} onOpenChange={setDeclineOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.consultations.declineTitle}</DialogTitle>
            <DialogDescription>{consultation.patient.name} · {consultation.chiefComplaint}</DialogDescription>
          </DialogHeader>
          <label htmlFor="decline-reason" className="text-xs font-medium">
            {t.consultations.declineReason}
          </label>
          <Textarea
            id="decline-reason"
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            placeholder={t.consultations.declineReasonPlaceholder}
            rows={3}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeclineOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button variant="destructive" onClick={decline} disabled={status.isPending}>
              {status.isPending && <Loader2 className="size-4 animate-spin" />}
              {t.consultations.declineConfirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PatientPanel({
  consultation,
  summary,
  isDoctor,
}: {
  consultation: ConsultationView;
  summary?: PatientSummary;
  isDoctor: boolean;
}) {
  const t = useT();
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <UserRound className="size-4 text-primary" />
        <h2 className="font-heading font-semibold">
          {isDoctor ? t.consultations.patientPanel : `Dr. ${consultation.doctor.name}`}
        </h2>
      </div>
      {isDoctor ? (
        <div className="mt-4 space-y-3 text-sm">
          <p>
            <Link href={`/patients/${consultation.patient.id}`} className="font-medium hover:underline">
              {consultation.patient.name}
            </Link>
            <span className="text-muted-foreground">
              {" "}
              · {summary?.age ?? consultation.patient.age} {t.common.years} ·{" "}
              {t.gender[(summary?.gender ?? consultation.patient.gender) as keyof typeof t.gender] ??
                consultation.patient.gender}
              {summary?.bloodGroup ? ` · ${summary.bloodGroup}` : ""}
            </span>
          </p>
          <p className="rounded-md bg-critical-soft px-2 py-1.5">
            <span className="font-medium text-critical">{t.profile.allergiesLabel}: </span>
            {summary?.allergies?.join(", ") || t.profile.noneRecorded}
          </p>
          <p>
            <span className="text-muted-foreground">{t.profile.conditionsLabel}: </span>
            {summary?.chronicConditions?.join(", ") || t.profile.noneRecorded}
          </p>
          <p>
            <span className="text-muted-foreground">{t.profile.medicationsLabel}: </span>
            {summary?.currentMedications?.join(", ") || t.profile.noneRecorded}
          </p>
          <p className="text-muted-foreground">{consultation.patient.district}</p>
        </div>
      ) : (
        <div className="mt-3 space-y-1 text-sm text-muted-foreground">
          <p>{consultation.doctor.hospital}</p>
          <p>
            {consultation.doctor.specialties
              .map((item) => t.specialty[item as keyof typeof t.specialty] ?? item)
              .join(" · ")}
          </p>
        </div>
      )}
    </section>
  );
}

/** What the doctor needs before reading the chat: the triage, and every earlier visit. */
function HistoryPanel({ consultation }: { consultation: ConsultationView }) {
  const t = useT();
  const { locale } = useLocale();
  const { data } = useConsultations();
  const previous = (data?.items ?? []).filter(
    (item) => item.patient.id === consultation.patient.id && item.id !== consultation.id,
  );
  const triage = consultation.triage;

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <History className="size-4 text-primary" />
        <h2 className="font-heading font-semibold">{t.consultations.historyPanel}</h2>
      </div>

      {triage && (
        <div className="mt-4 space-y-2 border-b border-border pb-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">{t.consultations.triageSummary}</p>
            <AiBadge source={triage.source} model={triage.model} />
          </div>
          <SeverityMeter severity={triage.severity} />
          <p className="text-sm leading-relaxed">{triage.summary}</p>
          <p className="text-xs text-muted-foreground">{t.triage.yourWords}</p>
          <blockquote className="border-l-2 border-border pl-3 text-sm italic text-muted-foreground">
            {triage.intake.description}
          </blockquote>
          {triage.redFlags.length > 0 && (
            <ul className="space-y-1 text-xs text-severe">
              {triage.redFlags.map((flag) => (
                <li key={flag} className="flex gap-1.5">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                  {t.redFlag[flag as keyof typeof t.redFlag] ?? flag}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="mt-4 text-xs font-medium text-muted-foreground">{t.consultations.previousConsultations}</p>
      {previous.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t.consultations.noPreviousConsultations}</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {previous.map((item) => (
            <li key={item.id}>
              <Link
                href={`/consultations/${item.id}`}
                className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
              >
                <span className="min-w-0">
                  <span className="block truncate">{item.chiefComplaint}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatRelative(item.requestedAt, locale, t.common.justNow)} · {t.consultationStatus[item.status]}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function InsightPanel({
  consultation,
  refreshing,
  onRefresh,
  onAdd,
}: {
  consultation: ConsultationView;
  refreshing: boolean;
  onRefresh: () => void;
  onAdd: (medicine: SuggestedMedicine) => void;
}) {
  const t = useT();
  const insight = consultation.aiInsight;
  return (
    <section className="rounded-xl border border-primary/20 bg-primary/5 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BrainCircuit className="size-4 text-primary" />
          <h2 className="font-heading font-semibold">{t.consultations.insightPanel}</h2>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t.consultations.refreshInsight}
          onClick={onRefresh}
          disabled={refreshing}
        >
          {refreshing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        </Button>
      </div>
      {!insight ? (
        <p className="mt-3 text-sm text-muted-foreground">{t.consultations.noInsightYet}</p>
      ) : (
        <div className="mt-4 space-y-4">
          <AiBadge source={insight.source} model="Gemma" />
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t.consultations.differentials}</p>
            <ul className="mt-2 space-y-1 text-sm">
              {insight.differentials.map((item) => (
                <li key={item.condition} className="flex justify-between gap-3">
                  <span>{item.condition}</span>
                  <span className="font-mono text-xs text-muted-foreground">{Math.round(item.likelihood * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
          {insight.suggestedTests.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">{t.triage.suggestedTests}</p>
              <ul className="mt-2 space-y-1 text-sm">
                {insight.suggestedTests.map((item) => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t.consultations.suggestedMedicines}</p>
            <div className="mt-2 space-y-2">
              {insight.suggestedMedicines.map((item) => (
                <div key={item.name} className="flex items-start justify-between gap-2 rounded-lg bg-background p-2 text-sm">
                  <div>
                    <p className="font-medium">
                      {item.name} {item.strength}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium">{t.consultations.rationale}: </span>
                      {item.rationale}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon-sm" onClick={() => onAdd(item)} aria-label={t.prescription.useSuggestion}>
                    <Check className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
          {insight.notes && <p className="text-sm text-muted-foreground">{insight.notes}</p>}
          <AiDisclaimer>{t.ai.insightDisclaimer}</AiDisclaimer>
        </div>
      )}
    </section>
  );
}

function Reports({
  reports,
  showOverlay,
  setShowOverlay,
  isDoctor,
  canUpload,
  uploading,
  onUpload,
  onAnalyze,
  analyzingId,
}: {
  reports: MedicalReport[];
  showOverlay: boolean;
  setShowOverlay: (value: boolean) => void;
  isDoctor: boolean;
  canUpload: boolean;
  uploading: boolean;
  onUpload: (file: File, kind: ReportKind) => void;
  onAnalyze: (id: string) => void;
  analyzingId?: string;
}) {
  const t = useT();
  const [kind, setKind] = useState<ReportKind>("xray");

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div>
        <h2 className="font-heading font-semibold">{t.consultations.reportsPanel}</h2>
        <p className="text-xs text-muted-foreground">{t.reports.uploadHint}</p>
      </div>

      {canUpload && (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-muted/60 p-3">
          <div className="min-w-44 flex-1">
            <label htmlFor="report-kind" className="text-xs font-medium">
              {t.reports.kindLabel}
            </label>
            <select
              id="report-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as ReportKind)}
              className={`mt-1 ${selectClass}`}
            >
              {REPORT_KINDS.map((item) => (
                <option key={item} value={item}>
                  {t.reportKind[item]}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted">
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Paperclip className="size-3.5" />}
            {uploading ? t.reports.uploading : t.reports.chooseFile}
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUpload(file, kind);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      )}

      {reports.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t.consultations.noReports}</p>
      ) : (
        <div className="mt-4 space-y-3">
          {reports.map((report) => (
            <ReportCard
              key={report.id}
              report={report}
              isDoctor={isDoctor}
              showOverlay={showOverlay}
              setShowOverlay={setShowOverlay}
              onAnalyze={onAnalyze}
              analyzing={analyzingId === report.id}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function ReportCard({
  report,
  isDoctor,
  showOverlay,
  setShowOverlay,
  onAnalyze,
  analyzing,
}: {
  report: MedicalReport;
  isDoctor: boolean;
  showOverlay: boolean;
  setShowOverlay: (value: boolean) => void;
  onAnalyze: (id: string) => void;
  analyzing: boolean;
}) {
  const t = useT();
  const analysis = report.analysis;
  const isImage = report.fileUrl.startsWith("data:image") || /\.(png|jpe?g|svg|webp)$/i.test(report.fileUrl);
  const boxed = analysis?.findings.filter((finding) => finding.box) ?? [];

  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <a href={report.fileUrl} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 hover:underline">
          {isImage ? <FileImage className="size-4 shrink-0 text-primary" /> : <FileText className="size-4 shrink-0 text-primary" />}
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{report.fileName}</span>
            <span className="text-xs text-muted-foreground">
              {t.reportKind[report.kind]} · {formatBytes(report.sizeBytes)}
            </span>
          </span>
        </a>
        {isDoctor && !analysis && (
          <Button size="sm" variant="outline" onClick={() => onAnalyze(report.id)} disabled={analyzing}>
            {analyzing ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {analyzing ? t.reports.analyzing : t.reports.analyze}
          </Button>
        )}
      </div>

      {isImage && (
        <div className="relative mt-3 overflow-hidden rounded-lg bg-black">
          {/* Data URLs from the upload can't go through next/image's optimizer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={report.fileUrl} alt={report.fileName} className="max-h-80 w-full object-contain" />
          {showOverlay &&
            boxed.map((finding) => (
              <div
                key={finding.label}
                className="absolute border-2 border-critical"
                style={{
                  left: `${finding.box!.x * 100}%`,
                  top: `${finding.box!.y * 100}%`,
                  width: `${finding.box!.w * 100}%`,
                  height: `${finding.box!.h * 100}%`,
                }}
              >
                <span className="absolute -top-5 left-0 whitespace-nowrap bg-critical px-1 text-[10px] text-white">
                  {finding.label}
                </span>
              </div>
            ))}
        </div>
      )}

      {analysis && (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium">{t.reports.analysisTitle}</p>
              <AiBadge source={analysis.source} model={analysis.model} />
            </div>
            {boxed.length > 0 && isImage && (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => setShowOverlay(!showOverlay)}>
                {showOverlay ? t.reports.hideOverlay : t.reports.showOverlay}
              </button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t.reports.region}: <span className="text-foreground">{analysis.region}</span>
          </p>
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t.reports.findings}</p>
            {analysis.findings.length === 0 ? (
              <p className="mt-1 text-sm">{t.reports.noFindings}</p>
            ) : (
              <ul className="mt-1 space-y-1 text-sm">
                {analysis.findings.map((finding) => {
                  const band = confidenceBand(finding.confidence);
                  const bandLabel =
                    band === "high" ? t.ai.confidenceHigh : band === "medium" ? t.ai.confidenceMedium : t.ai.confidenceLow;
                  return (
                    <li key={finding.label} className="flex justify-between gap-3">
                      <span>{finding.label}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {t.ai.confidence}: {bandLabel}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t.reports.impression}</p>
            <p className="mt-1 text-sm">{analysis.impression}</p>
            <div className="mt-2">
              <SeverityMeter severity={analysis.severity} />
            </div>
          </div>
          {analysis.followUp.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">{t.reports.followUpTitle}</p>
              <ul className="mt-1 space-y-0.5 text-sm">
                {analysis.followUp.map((code) => (
                  <li key={code}>• {t.followUp[code as keyof typeof t.followUp] ?? code}</li>
                ))}
              </ul>
            </div>
          )}
          <AiDisclaimer>{t.ai.reportDisclaimer}</AiDisclaimer>
        </div>
      )}
    </div>
  );
}

function PrescriptionPanel({
  diagnosis,
  setDiagnosis,
  medicines,
  setMedicines,
  advice,
  setAdvice,
  tests,
  setTests,
  followUp,
  setFollowUp,
  onIssue,
  issuing,
  suggestions,
  onAdd,
  allergies,
  dengueSuspected,
}: {
  diagnosis: string;
  setDiagnosis: (value: string) => void;
  medicines: Medicine[];
  setMedicines: (value: Medicine[]) => void;
  advice: string[];
  setAdvice: (value: string[]) => void;
  tests: string[];
  setTests: (value: string[]) => void;
  followUp: string;
  setFollowUp: (value: string) => void;
  onIssue: () => void;
  issuing: boolean;
  suggestions: SuggestedMedicine[];
  onAdd: (medicine: SuggestedMedicine) => void;
  allergies: string[];
  dengueSuspected: boolean;
}) {
  const t = useT();
  const allUsed = suggestions.length > 0 && suggestions.every((s) => medicines.some((m) => m.name === s.name));
  const update = (index: number, next: Medicine) =>
    setMedicines(medicines.map((item, itemIndex) => (itemIndex === index ? next : item)));

  return (
    <section className="rounded-xl border border-primary/30 bg-card p-4">
      <h2 className="font-heading font-semibold">{t.prescription.composeTitle}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{t.prescription.composeSubtitle}</p>

      <label htmlFor="rx-diagnosis" className="mt-4 block text-xs font-medium">
        {t.prescription.diagnosisLabel}
      </label>
      <Input
        id="rx-diagnosis"
        value={diagnosis}
        onChange={(e) => setDiagnosis(e.target.value)}
        placeholder={t.prescription.diagnosisPlaceholder}
        className="mt-1.5"
      />

      <div className="mt-4 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium">{t.prescription.medicinesLabel}</p>
          {suggestions.length > 0 &&
            (allUsed ? (
              <span className="text-xs text-muted-foreground">{t.prescription.usedAll}</span>
            ) : (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => suggestions.forEach(onAdd)}>
                {t.prescription.applyAllSuggestions}
              </button>
            ))}
        </div>

        <datalist id="formulary-names">
          {FORMULARY_NAMES.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        {medicines.map((medicine, index) => {
          const allergy = conflictsWithAllergies(medicine, allergies)
            ? allergies.find((item) => conflictsWithAllergies(medicine, [item]))
            : undefined;
          const nsaidWarning = dengueSuspected && isNsaid(medicine);
          const strengths = FORMULARY.filter(
            (entry) => entry.name.toLowerCase() === medicine.name.trim().toLowerCase(),
          ).flatMap((entry) => entry.strengths);
          return (
            <div
              key={index}
              className={`space-y-2 rounded-lg border p-2 ${allergy || nsaidWarning ? "border-critical/50 bg-critical-soft/40" : "border-transparent bg-muted"}`}
            >
              <div className="flex gap-2">
                <Input
                  aria-label={t.prescription.medicineName}
                  placeholder={t.prescription.medicineName}
                  list="formulary-names"
                  value={medicine.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    const entry = FORMULARY.find((item) => item.name.toLowerCase() === name.trim().toLowerCase());
                    update(index, {
                      ...medicine,
                      name,
                      form: entry && !medicine.strength ? entry.form : medicine.form,
                      strength: entry && !medicine.strength ? entry.strengths[0] : medicine.strength,
                    });
                  }}
                />
                <button
                  type="button"
                  aria-label={t.common.remove}
                  onClick={() => setMedicines(medicines.filter((_, itemIndex) => itemIndex !== index))}
                >
                  <X className="size-4 text-muted-foreground" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  aria-label={t.prescription.strength}
                  placeholder={t.prescription.strength}
                  list={`strengths-${index}`}
                  value={medicine.strength}
                  onChange={(e) => update(index, { ...medicine, strength: e.target.value })}
                />
                <datalist id={`strengths-${index}`}>
                  {strengths.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
                <select
                  aria-label={t.prescription.form}
                  value={medicine.form}
                  onChange={(e) => update(index, { ...medicine, form: e.target.value as MedicineForm })}
                  className={selectClass}
                >
                  {MEDICINE_FORMS.map((form) => (
                    <option key={form} value={form}>
                      {t.medicineForm[form]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t.prescription.frequencyLabel}
                  value={medicine.frequency}
                  onChange={(e) => update(index, { ...medicine, frequency: e.target.value })}
                  className={selectClass}
                >
                  {FREQUENCY_CODES.map((code) => (
                    <option key={code} value={code}>
                      {t.frequency[code]}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label={t.prescription.durationLabel}
                    type="number"
                    min={1}
                    value={medicine.durationDays}
                    onChange={(e) => update(index, { ...medicine, durationDays: Math.max(1, Number(e.target.value) || 1) })}
                  />
                  <span className="text-xs text-muted-foreground">{t.prescription.days}</span>
                </div>
              </div>
              <Input
                aria-label={t.prescription.instructionLabel}
                placeholder={t.prescription.instructionPlaceholder}
                value={medicine.instruction ?? ""}
                onChange={(e) => update(index, { ...medicine, instruction: e.target.value })}
              />
              {allergy && (
                <p className="flex gap-1.5 text-xs font-medium text-critical">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                  {fill(t.prescription.allergyConflict, { allergy })}
                </p>
              )}
              {nsaidWarning && (
                <p className="flex gap-1.5 text-xs font-medium text-critical">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                  {t.prescription.nsaidInDengue}
                </p>
              )}
            </div>
          );
        })}

        <Button type="button" variant="outline" size="sm" onClick={() => setMedicines([...medicines, emptyMedicine()])}>
          {t.prescription.addMedicine}
        </Button>
      </div>

      <ListEditor
        label={t.prescription.adviceLabel}
        values={advice}
        setValues={setAdvice}
        placeholder={t.prescription.advicePlaceholder}
        addLabel={t.prescription.addAdvice}
      />
      <ListEditor
        label={t.prescription.testsLabel}
        values={tests}
        setValues={setTests}
        placeholder={t.prescription.testsLabel}
        addLabel={t.prescription.addTest}
      />
      <div className="mt-3">
        <label htmlFor="rx-follow-up" className="text-xs font-medium">
          {t.prescription.followUpLabel}
        </label>
        <div className="mt-1.5 flex items-center gap-2">
          <Input
            id="rx-follow-up"
            type="number"
            min={1}
            value={followUp}
            onChange={(e) => setFollowUp(e.target.value)}
            className="w-24"
          />
          <span className="text-xs text-muted-foreground">{t.prescription.days}</span>
        </div>
      </div>
      <Button className="mt-5 w-full" disabled={issuing} onClick={onIssue}>
        {issuing ? t.prescription.issuing : t.prescription.issue}
      </Button>
    </section>
  );
}

function ListEditor({
  label,
  values,
  setValues,
  placeholder,
  addLabel,
}: {
  label: string;
  values: string[];
  setValues: (value: string[]) => void;
  placeholder: string;
  addLabel: string;
}) {
  const t = useT();
  return (
    <div className="mt-4 space-y-2">
      <p className="text-xs font-medium">{label}</p>
      {values.map((value, index) => (
        <div key={index} className="flex gap-2">
          <Input
            value={value}
            onChange={(e) => setValues(values.map((item, itemIndex) => (itemIndex === index ? e.target.value : item)))}
            placeholder={placeholder}
          />
          <button
            type="button"
            aria-label={t.common.remove}
            onClick={() => setValues(values.filter((_, itemIndex) => itemIndex !== index))}
          >
            <X className="mt-2 size-4 text-muted-foreground" />
          </button>
        </div>
      ))}
      <button type="button" className="text-xs text-primary hover:underline" onClick={() => setValues([...values, ""])}>
        + {addLabel}
      </button>
    </div>
  );
}
