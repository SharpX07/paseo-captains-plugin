// The AskUserQuestion form's pure model. A port of Paseo's
// packages/app/src/components/question-form-card-core.ts, so the answers the agent receives are
// the same as the ones its own composer sends.

export interface QuestionOption {
  label: string;
  description?: string;
}

export interface QuestionItem {
  question: string;
  header: string;
  options: QuestionOption[];
  multiSelect: boolean;
  allowOther: boolean;
  allowEmpty: boolean;
  placeholder?: string;
}

export type Selections = Record<number, ReadonlySet<number>>;
export type OtherTexts = Record<number, string>;

function text(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseOptions(raw: unknown): QuestionOption[] | null {
  if (!Array.isArray(raw)) return null;
  const options: QuestionOption[] = [];
  for (const option of raw as unknown[]) {
    if (!isRecord(option) || typeof option.label !== "string") return null;
    options.push({ label: option.label, description: text(option, "description") });
  }
  return options;
}

function parseQuestion(raw: unknown): QuestionItem | null {
  if (!isRecord(raw) || typeof raw.question !== "string" || typeof raw.header !== "string") {
    return null;
  }
  const options = parseOptions(raw.options);
  if (!options) return null;
  return {
    question: raw.question,
    header: raw.header,
    options,
    multiSelect: raw.multiSelect === true,
    allowOther: raw.allowOther === true || raw.isOther === true,
    allowEmpty: raw.allowEmpty === true,
    placeholder: text(raw, "placeholder"),
  };
}

export function parseQuestions(input: unknown): QuestionItem[] | null {
  if (!isRecord(input) || !Array.isArray(input.questions)) return null;
  const questions: QuestionItem[] = [];
  for (const raw of input.questions as unknown[]) {
    const question = parseQuestion(raw);
    if (!question) return null;
    questions.push(question);
  }
  return questions.length > 0 ? questions : null;
}

// A question with no options, or one that allows "Otro", takes free text.
export function takesText(question: QuestionItem): boolean {
  return question.options.length === 0 || question.allowOther;
}

export function isAnswered(
  question: QuestionItem,
  index: number,
  selections: Selections,
  others: OtherTexts,
): boolean {
  if ((selections[index]?.size ?? 0) > 0) return true;
  if (!takesText(question)) return false;
  if (others[index]?.trim()) return true;
  return question.allowEmpty;
}

function answerFor(
  question: QuestionItem,
  selected: ReadonlySet<number> | undefined,
  other: string | undefined,
): string | null {
  const labels = selected ? [...selected].map((index) => question.options[index].label) : [];
  if (takesText(question)) {
    // Multi-select keeps the checked options and appends the custom answer, the way Claude
    // Code's own form does. Single-select replaces the option.
    if (other) return question.multiSelect ? [...labels, other].join(", ") : other;
    if (question.allowEmpty && question.options.length === 0) return "";
  }
  return labels.length > 0 ? labels.join(", ") : null;
}

// Keyed by both the header and the question text: headers may repeat across questions.
export function buildAnswers(
  questions: readonly QuestionItem[],
  selections: Selections,
  others: OtherTexts,
): Record<string, string> {
  const answers: Record<string, string> = {};
  questions.forEach((question, index) => {
    const answer = answerFor(question, selections[index], others[index]?.trim());
    if (answer === null) return;
    answers[question.header] = answer;
    answers[question.question] = answer;
  });
  return answers;
}
