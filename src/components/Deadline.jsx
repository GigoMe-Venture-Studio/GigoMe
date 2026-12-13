import { deadlineInfo } from '../lib/dates.js';
import { useT } from '../lib/useLang.js';

// When a job stops being listed (jobs.expires_at, as a day in Milan:
// src/lib/dates.js): "Apply by Sat 20 Dec" in the text style it is given (on
// job cards the "Posted ..." style, next to it), or, on its last two days,
// "Apply by tomorrow" / "Last day to apply" as a plain tag (no new colour, no
// gold, nothing that moves). Nothing for a job without an expiry. On job
// cards, and twice on job pages: under the company and in "How to apply".
export default function Deadline({ job, className = '' }) {
  useT(); // drawn again in the other language
  const d = deadlineInfo(job);
  if (!d) return null;
  return <span className={d.soon ? 'tag deadline deadline-soon' : ('deadline ' + className).trim()}>{d.text}</span>;
}
