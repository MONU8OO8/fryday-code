/** The agent loop's providers as the UI shows them: who gets the code, and what to check about it. */

export type ProviderId = 'openai' | 'gemini' | 'xai';
export interface ProviderView { id: ProviderId; name: string; company: string; keySet: boolean }

/** The three, in the order the UI lists them. */
export const PROVIDERS: Array<{ id: ProviderId; company: string }> = [
  { id: 'openai', company: 'OpenAI' },
  { id: 'gemini', company: 'Google' },
  { id: 'xai', company: 'xAI' },
];

/** What allowing a provider means for a project's code, said plainly. */
export const DATA_USE: Record<ProviderId, string> = {
  openai: "The project's code and tasks are sent to OpenAI, under your API account's terms.",
  gemini: "The project's code and tasks are sent to Google. With a free-tier Gemini key Google may use what is sent to improve its products; check Google's current terms before allowing it.",
  xai: "The project's code and tasks are sent to xAI, under your API account's terms.",
};

/** A hint for the model box: the provider's own model ids are typed, never guessed for you. */
export const MODEL_HINT: Record<ProviderId, string> = {
  openai: 'an OpenAI model id',
  gemini: 'a Gemini model id',
  xai: 'a Grok model id',
};
