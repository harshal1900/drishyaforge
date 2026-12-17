export class TransientError extends Error {}   // nothing was created; safe to try again
export class AuthError extends Error {}        // sign-in expired or revoked
export class PermanentError extends Error {}   // trying again will not help
export class UnknownOutcome extends Error {}   // sent, no answer: a person must check
export class Interrupted extends Error {}  // pause or cancel arrived between chunks of a resumable upload
// Adapter contract: throw TransientError, AuthError or PermanentError only when certain that nothing was created.
// If a request was sent and the answer is missing or unexpected, throw UnknownOutcome.
