export type DelegationMode = "parallel" | "pipeline" | "dag" | "loop";
export type DelegationRunStatus = "queued" | "running" | "completed" | "failed" | "cancelled" | "skipped" | "interrupted";

export interface DelegationToolLocation {
  path: string;
  line?: number;
}

export interface DelegationToolStep {
  id: string;
  acpKind: "read" | "edit" | "delete" | "move" | "search" | "execute" | "think" | "fetch" | "other";
  title: string;
  summary: string;
  input?: string;
  output?: string;
  locations?: DelegationToolLocation[];
  state: string;
  startedAt?: number | null;
  updatedAt?: number | null;
}

export interface DelegationFileChange {
  path: string;
  changeType: string;
  diffStat?: string | null;
}

export interface DelegationTurnTrace {
  turnId: string;
  status: string;
  startedAt?: number | null;
  completedAt?: number | null;
  prompt: string;
  thought: string;
  steps: DelegationToolStep[];
  fileChanges: DelegationFileChange[];
  conclusion: string;
  error?: string | null;
}

export interface DelegationExecutionTrace {
  turns: DelegationTurnTrace[];
  thought: string;
  steps: DelegationToolStep[];
  fileChanges: DelegationFileChange[];
  conclusion: string;
  usage?: {
    tokens?: number | null;
    contextWindow?: number | null;
    inputTokens?: number | null;
    outputTokens?: number | null;
  } | null;
  modelLabel?: string | null;
}

export interface DelegationRun {
  runId: string;
  stepId: string;
  stepNumber: number;
  stageIndex: number;
  dependsOnStepIds: string[];
  dependsOnStepNumbers: number[];
  agentId: string;
  roleLabel: string;
  modelLabel?: string | null;
  prompt: string;
  capability: "readOnly" | "write";
  status: DelegationRunStatus;
  childThreadId?: string | null;
  durationMs: number;
  startedAt?: number | null;
  endedAt?: number | null;
  loopRound?: number | null;
  loopMaxRounds?: number | null;
  loopRole?: "worker" | "critic" | null;
  loopVerdict?: "pass" | "revise" | null;
  result?: string;
  error?: string | null;
  trace: DelegationExecutionTrace;
}

export interface DelegationBatch {
  batchId: string;
  owner: string;
  turnId?: string | null;
  mode: DelegationMode;
  summary: string;
  rationale?: string | null;
  selectionSource?: "explicit" | "auto";
  status: string;
  maxRounds?: number;
  currentRound?: number;
  stageCount: number;
  createdAt: number;
  updatedAt: number;
  completedAt?: number | null;
  runs: DelegationRun[];
}

export interface DelegationInspectionResult {
  threadId: string | null;
  batches: DelegationBatch[];
  standalone: DelegationRun[];
}
