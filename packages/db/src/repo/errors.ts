export class InsufficientBalanceError extends Error {
  constructor(
    public readonly balance: number,
    public readonly stake: number,
  ) {
    super(`Insufficient balance: have ${balance}, need ${stake}`);
    this.name = "InsufficientBalanceError";
  }
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}
