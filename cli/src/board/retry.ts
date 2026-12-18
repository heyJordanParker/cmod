export const isDeadline = (error: unknown): boolean => error instanceof Error && / passed (its|the) [\d.]+ s deadline/.test(error.message)

export async function retriedAfterDeadline<Answer>(run: () => Promise<Answer>): Promise<Answer> {
  return run()
}
