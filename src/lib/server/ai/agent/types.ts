/**
 * Coach agent turn types (mechanic metaphor: head / tools / memory / loop / guardrails).
 * Pure shapes - no $env, so the offline harness can import them.
 */

export type CoachIntent = 'tune' | 'plan' | 'advise' | 'search';

export type CoachChatRole = 'user' | 'assistant' | 'system' | 'tool';

export type CoachChatMessage = {
	role: CoachChatRole;
	content: string;
	/** Present on tool messages / assistant tool calls. */
	name?: string;
};

export type CoachPlanExercise = {
	exerciseId: string;
	sets: number;
	reps: number;
	restSec: number;
	weightKg?: number;
};

export type CoachPlanSnapshot = {
	name: string;
	exercises: CoachPlanExercise[];
};

export type CoachSessionSet = {
	weightKg: number;
	reps: number;
};

export type CoachSessionExercise = {
	exerciseId: string;
	sets: CoachSessionSet[];
};

export type CoachSessionSnapshot = {
	finishedAt: string;
	exercises: CoachSessionExercise[];
};

export type CoachAthleteContext = {
	plan?: CoachPlanSnapshot;
	recentSessions?: CoachSessionSnapshot[];
};

export type CoachProposalKind = 'plan' | 'tune';

export type CoachProposal = {
	kind: CoachProposalKind;
	name: string;
	summary: string;
	exercises: CoachPlanExercise[];
};

export type CoachToolName =
	| 'get_athlete_context'
	| 'search_exercises'
	| 'propose_plan'
	| 'propose_tune';

export type CoachToolCall = {
	name: CoachToolName;
	arguments: Record<string, unknown>;
};

export type CoachToolResult = {
	name: CoachToolName;
	ok: boolean;
	/** JSON-serialisable payload for the model. */
	data: unknown;
	/** Dropped unknown exercise ids (when relevant). */
	droppedUnknownIds?: number;
	proposal?: CoachProposal;
};

export type SpecialistRole = 'intent';

export type AgentStepKind = 'specialist' | 'model' | 'tool' | 'reply';

export type AgentStepLog = {
	kind: AgentStepKind;
	name?: string;
	ok: boolean;
	ms: number;
};

export type CoachTurnInput = {
	messages: CoachChatMessage[];
	context: CoachAthleteContext;
	maxSteps: number;
};

export type CoachTurnOk = {
	ok: true;
	reply: string;
	intent: CoachIntent | null;
	proposal: CoachProposal | null;
	provider: string;
	model: string;
	steps: AgentStepLog[];
	droppedUnknownIds: number;
};

export type CoachTurnErr = {
	ok: false;
	code: 'invalid_input' | 'unavailable' | 'upstream' | 'max_steps';
	error: string;
	steps: AgentStepLog[];
};

export type CoachTurnResult = CoachTurnOk | CoachTurnErr;

/** Injected model for the loop (live LLM or fixture). */
export type CoachModelDecision =
	| { type: 'reply'; content: string }
	| { type: 'tool'; call: CoachToolCall };

export type CoachModelAdapter = {
	provider: string;
	model: string;
	decide: (input: {
		messages: CoachChatMessage[];
		system: string;
		stepIndex: number;
	}) => Promise<CoachModelDecision>;
};

export type CoachToolRunner = (
	call: CoachToolCall,
	ctx: CoachAthleteContext
) => Promise<CoachToolResult>;
