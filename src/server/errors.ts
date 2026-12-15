/** An error whose message is safe and useful to show to the person who triggered it. */
export class AppError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppError';
  }
}
