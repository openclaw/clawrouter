export async function bounded<T>(work: Promise<T>, ms = 2000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error('effect_deadline')), ms);
    })]);
  } finally { clearTimeout(timer); }
}
