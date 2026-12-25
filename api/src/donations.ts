// A shelter's bank accounts for donations (migrations 0023, 0024): owners edit them in the portal (portal.ts),
// adopters read them on pet profiles (pets.ts). Patiamor never touches the money.

/** Shelters often bank in more than one place; four covers that without turning the profile into a list. */
export const MAX_DONATION_ACCOUNTS = 4;

/** A shelter (`s`) whose accounts wait for an admin to confirm them: it was claimed with only a code (migration 0029). */
export const ACCOUNTS_WAIT = `s.donations_held = 1 AND s.status = 'verified' AND EXISTS (SELECT 1 FROM shelter_donation_accounts a WHERE a.shelter_id = s.id)`;

/** The accounts and note of a shelter (`s`) as JSON text: what an admin sees before confirming them. The confirmation
 *  sends the same text back, so accounts changed in between aren't confirmed unseen. */
export const ACCOUNTS_SEEN = `json_object('accounts', json((SELECT json_group_array(json_object('bank', a.bank, 'accountType', a.account_type, 'account', a.account, 'holder', a.holder, 'holderId', a.holder_id))
    FROM (SELECT * FROM shelter_donation_accounts WHERE shelter_id = s.id ORDER BY position) a)), 'note', s.donation_note)`;

type AccountRow = { bank: string; account_type: 'ahorros' | 'corriente'; account: string; holder: string; holder_id: string | null };

/** The accounts as the app shows them, with the shelter's note, or null when it has given none. Those an admin has
 *  yet to confirm (migration 0029) are only for the shelter itself: `own`. */
export async function donationFor(db: D1Database, shelterId: string, note: string | null, own = false) {
  const { results } = await db
    .prepare(
      'SELECT a.bank, a.account_type, a.account, a.holder, a.holder_id FROM shelter_donation_accounts a JOIN shelters s ON s.id = a.shelter_id WHERE a.shelter_id = ? AND (? OR s.donations_held = 0) ORDER BY a.position',
    )
    .bind(shelterId, own ? 1 : 0)
    .all<AccountRow>();
  if (!results.length) return null;
  return { accounts: results.map((r) => ({ bank: r.bank, accountType: r.account_type, account: r.account, holder: r.holder, holderId: r.holder_id })), note };
}
