/** First token of a full name, used in the greeting and the top bar. */
export const firstNameOf = (fullName: string): string => {
  const [firstName] = fullName.trim().split(/\s+/);
  return firstName || fullName;
};
