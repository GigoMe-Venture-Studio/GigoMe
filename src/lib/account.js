import { supabase } from './supabase.js';
import { t } from './i18n.js';

// The logged-in user's profile with their university's name (for /account).
export async function fetchAccount(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('full_name, degree_level, graduation_year, account_type, student_verification, other_university, universities(name)')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.account_type !== 'company') return data;
  // Who's posting, for the wording only ("your poster profile" for a private
  // person): if it can't be read, the page uses the business wording.
  const company = await supabase.from('companies').select('advertiser_type').eq('owner_id', userId).maybeSingle();
  return { ...data, advertiser_type: (company.data && company.data.advertiser_type) || null };
}

// Deletes the caller's own account: the database function works only on the
// logged-in user. Returns an error message, or null when it's done.
export async function deleteMyAccount() {
  const { error } = await supabase.rpc('delete_my_account');
  return error ? t('account.deleteError') : null;
}

// After deleting: clear the session on this device. The server may refuse the
// logout (the user is gone), but supabase-js clears the local session anyway.
export function endDeletedSession() {
  return supabase.auth.signOut({ scope: 'local' }).catch(() => {});
}
