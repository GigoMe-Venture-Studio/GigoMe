// Approved company logos for the pages that show them (job cards, job pages,
// company pages). No list or page query carries logos: each card or header
// asks for its company's, and those on screen are asked for together, one
// small query (only companies that have a logo, only the logo), each company
// once per visit. If it fails (or before the logo migration is applied),
// the monograms simply stay.
import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { logoSrc } from './logos.js';

const known = new Map(); // company id -> data: URI, or null (no logo)
const listeners = new Map(); // company id -> Set of callbacks
let queued = new Set();
let timer = 0;

async function flush() {
  const ids = [...queued];
  queued = new Set();
  timer = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    let rows = [];
    try {
      const { data, error } = await supabase.from('companies').select('id, logo').in('id', part).not('logo', 'is', null);
      if (!error) rows = data || [];
    } catch {
      // No logos this time: the monograms stay.
    }
    const found = new Map(rows.map((r) => [r.id, logoSrc(r.logo)]));
    for (const id of part) {
      known.set(id, found.get(id) || null);
      for (const fn of listeners.get(id) || []) fn();
    }
  }
}

// The company's approved logo as a data: URI, or null (none, or not loaded
// yet: the monogram shows meanwhile).
export function useCompanyLogo(companyId) {
  const [src, setSrc] = useState(() => (companyId && known.get(companyId)) || null);
  useEffect(() => {
    if (!companyId || !supabase) return undefined;
    const update = () => setSrc(known.get(companyId) || null);
    if (known.has(companyId)) {
      update();
      return undefined;
    }
    if (!listeners.has(companyId)) listeners.set(companyId, new Set());
    listeners.get(companyId).add(update);
    queued.add(companyId);
    if (!timer) timer = setTimeout(flush, 0);
    return () => listeners.get(companyId).delete(update);
  }, [companyId]);
  return src;
}
