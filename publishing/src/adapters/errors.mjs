export class TransientError extends Error {}   // nothing was created; safe to try again
export class AuthError extends Error {}        // sign-in expired or revoked
export class PermanentError extends Error {}   // trying again will not help
export class UnknownOutcome extends Error {}   // sent, no answer: a person must check
