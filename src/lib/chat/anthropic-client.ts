import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import type { ModelClient } from './engine';

let cached: Anthropic | null = null;

/** The API key is read from the server environment only. It is never sent to the browser or logged. */
export function getModelClient(): ModelClient | null {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!cached) {
    cached = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      timeout: 60_000, // per attempt, in milliseconds
      maxRetries: 3, // the SDK retries 429 and 5xx with exponential backoff
    });
  }
  const client = cached;
  return {
    stream: (params, options) => client.beta.messages.stream(params, { signal: options.signal }),
    complete: (params) => client.beta.messages.create({ ...params, stream: false }),
  };
}

/** A short message that is safe to show to the user. Never includes request content. */
export function friendlyModelError(err: unknown): string {
  if (err instanceof Anthropic.RateLimitError) return 'The AI service is busy right now. Try again in a minute.';
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return 'The AI service is not set up correctly. Ask the owner to check the API key.';
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) return 'That took too long. Try again, or ask a narrower question.';
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach the AI service. Check your connection and try again.";
  if (err instanceof Anthropic.BadRequestError) return "That request couldn't be processed. Try rephrasing it.";
  if (err instanceof Anthropic.APIError) return 'The AI service had a problem. Try again in a moment.';
  return 'Something went wrong answering that. Try again.';
}

/** Safe for server logs: the error class and HTTP status only. */
export function describeErrorForLog(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `${err.constructor.name} status=${err.status ?? 'n/a'}`;
  return err instanceof Error ? err.constructor.name : 'UnknownError';
}
