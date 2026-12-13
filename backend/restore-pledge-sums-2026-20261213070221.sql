-- Puts back exactly what was cleared. Run as one block.
START TRANSACTION;
INSERT INTO pledge_payments SELECT * FROM `zz_backup_pledge_payments_2026_20261213070221`;
UPDATE member_pledges mp
  JOIN `zz_backup_member_pledges_2026_20261213070221` b ON b.id = mp.id
  SET mp.status = b.status,
      mp.annual_amount = b.annual_amount,
      mp.signed_date = b.signed_date,
      mp.is_fulfilled = b.is_fulfilled,
      mp.import_batch = b.import_batch,
      mp.rejection_reason = b.rejection_reason,
      mp.is_placeholder = b.is_placeholder,
      mp.staged_amount = b.staged_amount;
UPDATE pledge_campaigns pc
  JOIN `zz_backup_pledge_campaigns_2026_20261213070221` b ON b.id = pc.id
  SET pc.target_amount = b.target_amount;
COMMIT;
