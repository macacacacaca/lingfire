// Whether `wait` ms have passed since `last`. A `last` in the future means the clock was wrong, so that counts as due.
export const isDue = (last, wait, now = Date.now()) => now < last || now - last >= wait;
