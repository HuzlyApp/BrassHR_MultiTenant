/** Remove a resume experience sentence appended to an otherwise valid job title. */
export function normalizeJobRoleLabel(value: string | null | undefined): string {
  const role = value?.trim() ?? "";
  const experience = role.match(/[ ]+with[ ]+(?:(?:over|more than|nearly|about|at least)[ ]+)?(?:[0-9]+[+]?|one|two|three|four|five|six|seven|eight|nine|ten)[ ]+years?(?:[ ]+of)?[ ]+/i);
  return experience?.index ? role.slice(0, experience.index).trim() : role;
}
