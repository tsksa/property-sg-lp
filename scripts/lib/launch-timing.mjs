// The catalogue, project page and timeline must use the same precision.
// A half-year target gives no basis for choosing a quarter or a booking day.
export const launchWindowPattern = /^\d{4}-(?:0[1-9]|1[0-2]|Q[1-4]|H[12])$/;

export function formatDate(value) {
  if (!value) return null;
  return new Intl.DateTimeFormat('en-SG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`));
}

export function launchWindowLabel(value) {
  const [year, period] = value.split('-');
  if (period.startsWith('H')) return `${period[1]}H ${year}`;
  if (period.startsWith('Q')) return `${period} ${year}`;
  return new Intl.DateTimeFormat('en-SG', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${value}-01T00:00:00Z`));
}

export function launchMilestones(project) {
  const parts = [];
  const { previewDate, applicationDeadline, bookingDate } = project;
  if (previewDate && applicationDeadline) {
    const start = previewDate.slice(0, 7) === applicationDeadline.slice(0, 7)
      ? Number(previewDate.slice(-2)) : formatDate(previewDate);
    parts.push(`E-applications ${start}–${formatDate(applicationDeadline)}`);
  } else if (previewDate) {
    parts.push(`Preview ${formatDate(previewDate)}`);
  }
  if (bookingDate) parts.push(`Booking ${formatDate(bookingDate)}`);
  return parts;
}
