/**
 * Confirmation text for deleting a shared catalog entry. Used by the details page and the profile's
 * Created tab. `trackerCount` is undefined when the fresh count couldn't be fetched.
 */
export function catalogDeleteMessage(title: string | undefined, trackerCount: number | undefined): string {
  const name = title ? `“${title}”` : 'This certification';
  const impact =
    trackerCount === undefined
      ? ' Anyone who saved it will lose their progress.'
      : trackerCount === 0
        ? ''
        : ` ${trackerCount === 1 ? '1 person has' : `${trackerCount} people have`} saved it; their progress (passed/failed status) will be removed too.`;
  return `${name} will be removed from the shared catalog for everyone.${impact} This can’t be undone.`;
}
