export interface WorkflowStep {
  readonly text: string;
  readonly id: string | undefined;
  readonly condition: string | undefined;
  readonly readsSecrets: boolean;
}

const STEP_ID = /^(?: {8})?id: (\S+)$/mu;
const STEP_CONDITION = /^(?: {8})?if: ([^\r\n]+)$(?!\n(?:[ \t]*\n)* {9,}\S)/mu;

export function jobSteps(workflow: string, job: string): WorkflowStep[] {
  const jobStart = workflow.search(new RegExp(`^  ${job}:$`, "mu"));
  if (jobStart === -1) {
    throw new Error(`the workflow has no job ${job}`);
  }
  const rest = workflow.slice(jobStart + 1);
  const next = rest.search(/^ {2}[a-z][a-z-]*:$/mu);
  const body = next === -1 ? rest : rest.slice(0, next);
  const steps = body.split(/\n {6}- /u).slice(1);
  return steps.map((text) => ({
    text,
    id: STEP_ID.exec(text)?.[1],
    condition: STEP_CONDITION.exec(text)?.[1],
    readsSecrets: /\$\{\{\s*secrets\./u.test(text),
  }));
}

export function ungatedSigningSteps(
  workflow: string,
  job: string,
  checkStepId: string,
): string[] {
  const steps = jobSteps(workflow, job);
  const checkIndex = steps.findIndex((step) => step.id === checkStepId);
  if (checkIndex === -1) {
    throw new Error(
      `the ${job} job has no signing step with id ${checkStepId}`,
    );
  }
  const gate = `steps.${checkStepId}.outputs.configured == 'true'`;
  return steps
    .slice(checkIndex + 1)
    .filter((step) => step.condition !== gate)
    .map((step) => step.text.split("\n")[0] ?? "");
}
