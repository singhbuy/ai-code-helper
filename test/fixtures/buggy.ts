// Sample for testing "Lint Current File": contains planted bugs.

interface User {
  name: string;
  email?: string;
}

export function lastItem<T>(items: T[]): T {
  return items[items.length]; // off-by-one
}

export function domainOf(user: User): string {
  return user.email.split("@")[1]; // email may be undefined
}

export async function loadConfig(path: string) {
  try {
    const res = await fetch(path);
    return await res.json();
  } catch (e) {} // error swallowed
}

export function average(nums: number[]): number {
  let total = 0;
  for (let i = 0; i <= nums.length; i++) total += nums[i];
  return total / nums.length; // divides by zero on empty input
}
