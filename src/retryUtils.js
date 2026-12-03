export function isTransientError(error) {
  const message = String(error?.message || error || '').toLowerCase();
  return message.includes('429') ||
    message.includes('503') ||
    message.includes('502') ||
    message.includes('timeout') ||
    message.includes('timed out') ||
    message.includes('connection closed') ||
    message.includes('econnreset') ||
    message.includes('econnrefused') ||
    message.includes('temporarily') ||
    message.includes('rate limit') ||
    message.includes('network');
}

export async function retryAsync(operation, { attempts = 3, baseDelayMs = 750, shouldRetry = isTransientError } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !shouldRetry(error)) throw error;
      await new Promise(resolve => setTimeout(resolve, baseDelayMs * (2 ** (attempt - 1))));
    }
  }
  throw lastError;
}
