import { useMemo } from 'react';

// Bilingual translations — English (en) and Swahili (sw)
export const translations = {
  en: {
    // ── Nav ──────────────────────────────────────────────────────
    dashboard:      'Dashboard',
    members:        'Members',
    groups:         'Groups',
    announcements:  'Announcements',
    settings:       'Settings',
    logout:         'Sign Out',
      tab_upload: "Upload",

    // ── Auth ─────────────────────────────────────────────────────
    login:          'Sign In',
    register:       'Register',
    email:          'Email Address',
    password:       'Password',
    full_name:      'Full Name',
    phone:          'Phone Number',
    welcome_back:   'Welcome back',
    sign_in_to:     'Sign in to your church portal',
    no_account:     "Don't have an account?",
    have_account:   'Already have an account?',

    /* ── Getting an account: what to do when it will not work ──────────────
     * Ref: BSS-KKKT-2026-067
     *
     * Two things went wrong during the first Sunday of OTP registration, and
     * both looked identical to the person trying: the parish had a different
     * number recorded for them, or they were not in the register at all.
     * Either way they typed a number, received a code, and nothing happened.
     *
     * ⚠ From a phone number alone the server CANNOT tell those two apart — a
     *   number that is absent from users.phone is absent whether the person is
     *   a stranger or a member whose number was mistyped. So there is one
     *   honest message, and it names both possibilities rather than guessing.
     *   Splitting it needs a second identifier on the form; see the note on
     *   requestPhoneOTP in lib/api.js.
     */
    otp_help_title:   'Having trouble getting an account?',
    otp_help_body:    'You can only register with the phone number the parish '
                      + 'has recorded for you. If it does not work, the office '
                      + 'may have a different number for you, or you may not be '
                      + 'in the register yet. Enter your pledge number and we '
                      + 'will tell you which it is. Visit the parish office to '
                      + 'check your number or to be added.',
    otp_not_in_register_title: 'This number is not in the parish register',
    otp_not_in_register_body:  'Either you are not registered yet, or the number '
                      + 'recorded for you is different from this one. Please '
                      + 'visit the parish office to check your number or to '
                      + 'register. The wazee of your jumuiya can also confirm '
                      + 'which number the parish holds.',
    /* The two failures told apart by the ahadi number (BSS-KKKT-2026-067). */
    otp_ahadi_label:  'Pledge number (namba ya ahadi)',
    otp_ahadi_hint:   'From your pledge card. It lets us tell you exactly what '
                      + 'is wrong if sign-in fails.',
    /* ⚠ Deliberately does NOT say "we have a different number for you". The
     * parish has seen members quote an ahadi number belonging to someone else,
     * so that sentence is sometimes a false statement about the caller's own
     * record — and a true one about a stranger's. This wording holds either
     * way and gives away nothing about whose record matched. */
    otp_mismatch_title: 'These two do not match our records',
    otp_mismatch_body:  'The pledge number and phone number you entered do not '
                      + 'go together in our records. Either the number we have '
                      + 'for you is out of date, or the pledge number is not '
                      + 'yours. Call Tehama below and they will check.',
    otp_unregistered_title: 'You are not in the parish register yet',
    otp_unregistered_body:  'Visit the parish office to be registered first. '
                      + 'Once the office has added you, sign in with the phone '
                      + 'number they recorded.',
    otp_call_tehama:  'Trouble signing in? Call Tehama',

    otp_account_pending_title: 'Your account is waiting for approval',
    otp_account_pending_body:  'Your number is in the register. A leader still '
                      + 'has to approve the account before you can sign in.',
    parish_office:    'Parish office',

    // ── Roles ────────────────────────────────────────────────────
    pastor:         'Pastor',
    elder:          'Elder',
    group_leader:   'Group Leader',
    member:         'Member',

    // ── Dashboard overview ───────────────────────────────────────
    total_members:        'Total Members',
    active_members:       'Active Members',
    total_groups:         'Groups',
    recent_announcements: 'Recent Announcements',

    // ── Announcements ────────────────────────────────────────────
    new_announcement: 'New Announcement',
    title_english:    'Title (English)',
    title_swahili:    'Title (Swahili)',
    body_english:     'Message (English)',
    body_swahili:     'Message (Swahili)',
    broadcast_to:     'Broadcast to',
    entire_church:    'Entire Church',
    my_group:         'My Group Only',
    publish:          'Publish',
    posted_by:        'Posted by',

    // ── Members ──────────────────────────────────────────────────
    add_member:    'Add Member',
    deactivate:    'Deactivate',
    activate:      'Activate',
    delete_member: 'Remove Member',
    assign_group:  'Assign Group',
    member_since:  'Member since',

    // ── Groups ───────────────────────────────────────────────────
    new_group:     'New Group',
    group_type:    'Group Type',
    group_name_en: 'Group Name (English)',
    group_name_sw: 'Group Name (Swahili)',
    members_count: 'Members',

    // ── Common actions ───────────────────────────────────────────
    save:           'Save',
    cancel:         'Cancel',
    delete:         'Delete',
    edit:           'Edit',
    loading:        'Loading...',
    no_data:        'Nothing here yet',
    confirm_delete: 'Are you sure you want to delete this?',
    search:         'Search...',
    active:         'Active',
    inactive:       'Inactive',
    all:            'All',
    church:         'Church',
    clear:          'Clear',
    reset:          'Reset',
    view:           'View',
    open:           'Open',
    sending:        'Sending…',

    // ── Sunday Operations Dashboard ──────────────────────────────
    it_team:         'Church IT Team',
    dashboard_title: 'Sunday Operations Dashboard',

    // Tabs
    tab_channel:   'Channel Stats',
    tab_checklist: 'Sunday Checklist',
    tab_whatsapp:  'WhatsApp',

    // Status
    live_now:      'LIVE',
    offline:       'Offline',
    watching:      'watching',
    stream_status: 'Stream Status',
    open_stream:   'Open Stream',
    stats_updated: 'Stats updated',
    updated:       'Updated',

    // Channel stats
    subscribers:      'Subscribers',
    total_views:      'Total Views',
    watch_hours_12m:  'Watch Hours (12m)',
    videos_published: 'Videos Published',
    videos:           'Videos',
    target:           'Target',
    ypp_tracker:      'YPP Qualification Tracker',
    met:              'Met',
    oauth_needed:     'OAuth2 setup needed',
    oauth_run:        'Run',
    setup_needed:     'Setup needed',
    api_error:        'API error',
    quick_stats:      'Quick Stats',
    recent_uploads:   'Recent Uploads',
    no_videos_yet:    'No videos uploaded yet',
    views:            'views',
    likes:            'likes',

    // Relative time
    today:     'Today',
    yesterday: 'Yesterday',
    days_ago:  'd ago',
    weeks_ago: 'w ago',

    // Checklist
    service_readiness: 'Service Readiness',
    readiness:         'Readiness',
    tasks_done:        'tasks done',
    all_checks_done:   'All checks done — ready to go live!',
    items_remaining:   'items remaining',

    // Checklist sections
    section_pre_stream:  'Pre-Stream Setup',
    section_go_live:     'Go Live',
    section_during:      'During Service',
    section_post_stream: 'Post-Stream',

    // Checklist items — Pre-Stream
    check_gmail:       'Log into church Gmail account',
    check_obs_open:    'Open OBS Studio on streaming laptop',
    check_stream_key:  'Paste YouTube stream key into OBS',
    check_scene_check: 'Verify scenes: Camera, Screen Share, Bumper',
    check_audio_check: 'Audio levels checked (Focusrite interface)',
    check_camera1:     'Camera 1 (main) powered & framed',
    check_camera2:     'Camera 2 (wide) powered & framed',
    check_wireless:    'Wireless transmitter/receiver paired',
    check_internet:    'Internet connection confirmed (fiber/hotspot)',
    check_backup_rec:  'SD cards inserted & recording started (backup)',

    // Checklist items — Go Live
    check_yt_dashboard:  'Open YouTube Studio → Go Live',
    check_schedule_set:  'Stream title & thumbnail set',
    check_obs_start:     'OBS: Start Streaming',
    check_preview_check: 'Check YouTube preview — video & audio OK',
    check_chat_pinned:   'Pin giving details in live chat (M-Pesa/Airtel)',
    check_announce:      'Signal pastor/MC: stream is live',

    // Checklist items — During Service
    check_monitor_chat:     'Monitor live chat (assign 1 team member)',
    check_camera_switch:    'Switch cameras during sermon/worship',
    check_copyright_watch:  'Watch for copyrighted music — mute if needed',
    check_internet_monitor: 'Check internet stability every 15 min',
    check_super_thanks:     'Respond to Super Thanks in chat',

    // Checklist items — Post-Stream
    check_obs_stop:       'OBS: Stop Streaming',
    check_end_stream:     'End live stream on YouTube Studio',
    check_backup_copy:    'Copy SD card recordings to external SSD',
    check_upload_edit:    'Upload edited recording within 24 hours',
    check_title_tags:     'Add optimised title, description & tags',
    check_whatsapp_share: 'Share video link in church WhatsApp groups',
    check_analytics:      'Log views & watch time in tracking sheet',

    // ── WhatsApp tab ─────────────────────────────────────────────
    wa_stream_detected:          'Stream detected',
    wa_no_stream:                'No active stream detected',
    wa_auto_details:             'Live notification will use current stream details automatically.',
    wa_fill_manual:              'Fill in details below to send a manual notification.',
    wa_manual_details:           'Manual Notification Details',
    wa_stream_title_label:       'Stream / Video Title',
    wa_stream_title_placeholder: 'e.g. Sunday Service — 25 March 2025',
    wa_url_label:                'YouTube URL',
    wa_send_live:                'Send Live Notification',
    wa_send_test:                'Send Test Message',
    wa_preview:                  'Message Preview',
    wa_send_log:                 'Send Log',
    wa_live_notif:               'Live notification',
    wa_test_msg:                 'Test message',
    wa_sent_to:                  'Sent to',
    wa_recipients:               'recipients',
    wa_test_delivered:           'Test delivered',
    wa_default_title:            'Sunday Service',

    // ── English ──────────────────────────────────────────────────
    // ── Pledges tab ──────────────────────────────────────────────
    pl_title:                 'Pledges',
    pl_subscription_one:      'subscription',
    pl_subscription_many:     'subscriptions',
    pl_select_member:         'Select a member to view their pledges.',
    pl_empty_title:           'No pledge subscriptions yet',
    pl_empty_cta:             'Subscribe to a campaign',
 
    pl_status_active:         'Active',
    pl_status_pending:        'Pending approval',
    pl_status_rejected:       'Rejected',
    pl_status_inactive:       'Inactive',
 
    pl_paid:                  'Paid',
    pl_pledged:               'Pledged',
    pl_fulfilled:             'fulfilled',
    pl_subscribed:            'Subscribed',
    pl_last_payment:          'Last payment',
    pl_view_payments:         'View payments →',
    pl_approve:               'Approve',
    pl_reject:                'Reject',
    pl_remove:                'Remove',
    pl_confirm_remove:        'Remove this pledge subscription?',
 
    pl_subscribe_title:       'Subscribe to Campaign',
    pl_subscribe:             'Subscribe',
    pl_subscribing:           'Subscribing…',
    pl_campaign:              'Campaign',
    pl_select_campaign:       '— Select campaign —',
    pl_no_campaigns_available:'No open campaigns left for this member.',
    pl_amount:                'Pledge Amount',
    pl_amount_placeholder:    'e.g. 500,000',
    pl_type:                  'Pledge Type',
    pl_type_annual:           'Annual (lump-sum)',
    pl_type_monthly:          'Monthly instalments',
    pl_type_weekly:           'Weekly instalments',
    pl_type_one_time:         'One-time gift',
    pl_type_short_annual:     'Annual',
    pl_type_short_monthly:    'Monthly',
    pl_type_short_weekly:     'Weekly',
    pl_type_short_one_time:   'One-time',
    pl_notes:                 'Notes (optional)',
    pl_notes_placeholder:     'Any notes about this pledge…',
 
    pl_err_select_campaign:   'Select a campaign.',
    pl_err_invalid_amount:    'Enter a valid pledge amount.',
    pl_err_subscribe:         'Failed to subscribe. Please try again.',
    pl_err_load:              'Failed to load pledges.',
    pl_err_action:            'Action failed.',
    pl_err_delete:            'Delete failed.',


        // ── Campaigns tab ────────────────────────────────────────────
    cp_new_campaign:          'New Campaign',
    cp_campaign_one:          'campaign',
    cp_campaign_many:         'campaigns',
    cp_all_years:             'All years',
    cp_all_scopes:            'All scopes',
    cp_scope_church:          'Church-wide',
    cp_scope_group:           'Group',
    cp_scope_member:          'Member',
// BSS-KKKT-2026-029 — scopes this form cannot submit are no longer offered,
// and the fields updateCampaign ignores are no longer editable.
cp_err_scope_unavailable: 'That scope cannot be created from this form yet.',
cp_scope_none_available:
  'Your access covers your own group only, and this form cannot yet name a group for the campaign. Ask Fedha na Mipango or Tehama to create it.',
cp_fixed_after_create:    'Type and year are fixed once a campaign exists.',
    cp_group:                 'Group',
    cp_members:               'Members',
    cp_collected:             'Collected',
    cp_pledged:               'Pledged',
    cp_expand:                'Expand',
    cp_view_pledges:          'View Pledges',
    cp_created_by:            'Created by',
    cp_empty_title:           'No campaigns found',
    cp_empty_body:            'Adjust your filters or create a new pledge campaign.',
 
    cp_new_title:             'New Pledge Campaign',
    cp_new_subtitle:          'Create a new ahadi campaign',
    cp_edit_title:            'Edit Campaign',
    cp_editing:               'Editing: {name}',
    cp_name:                  'Campaign Name',
    cp_name_placeholder:      'e.g. Jengo 2026',
    cp_pledge_type:           'Pledge Type',
    cp_select_type:           'Select type…',
    cp_year:                  'Year',
    cp_scope:                 'Scope',
    cp_target:                'Target Amount (TShs) — optional',
    cp_start_date:            'Start Date',
    cp_end_date:              'End Date',
    cp_description:           'Description — optional',
    cp_description_placeholder:'Brief description for this campaign…',
    cp_saving:                'Saving…',
    cp_save_changes:          'Save Changes',
    cp_create:                'Create Campaign',
 
    cp_deactivate:            'Deactivate',
    cp_deactivate_title:      'Deactivate Campaign?',
    cp_deactivate_body:       'will be deactivated. Existing pledges and payment history are preserved.',
    cp_deactivate_pledges:    'This campaign has {n} member pledge(s).',
    cp_deactivating:          'Deactivating…',
 
    cp_toast_created:         'Campaign "{name}" created.',
    cp_toast_updated:         'Campaign "{name}" updated.',
    cp_toast_deactivated:     '"{name}" deactivated.',
    cp_toast_affected:        '({n} pledge(s) affected)',
 
    cp_err_name:              'Campaign name is required.',
    cp_err_type:              'Pledge type is required.',
    cp_err_year:              'Year is required.',
    cp_err_save:              'Save failed.',
    cp_err_delete:            'Delete failed.',
    pl_pick_member:        'Select a Member',
pl_err_load_members:   'Failed to load members.',
pl_no_members_found:   'No members found.',

rp_title:            'Pledge Report',
rp_export_csv:       'Export CSV',
rp_all_campaigns:    'All campaigns',
rp_all_groups:       'All groups',
rp_all_statuses:     'All statuses',
rp_total_pledged:    'Total Pledged',
rp_total_paid:       'Total Paid',
rp_outstanding:      'Outstanding',
rp_overall_progress: 'Overall Progress',
rp_pledges:          'pledges',
rp_fulfilled:        'fulfilled',
rp_remaining:        'remaining',
rp_active_campaigns: 'active campaigns',
rp_no_data:          'No data for the selected filters.',
rp_col_member:       'Member',
rp_col_group:        'Group',
rp_col_campaign:     'Campaign',
rp_col_type:         'Type',
rp_col_pledged:      'Pledged',
rp_col_paid:         'Paid',
rp_col_balance:      'Balance',
rp_col_progress:     'Progress',

pl_pick_campaign_first:   'Select a campaign first',
pl_pick_campaign_hint:    'Choose a campaign above to see its members.',
pl_select_campaign_first: 'Select a campaign...',
pl_filter_campaign:       'Campaign',
pl_search_member:         'Search by name, phone or ahadi number...',

// BSS-KKKT-2026-028 — the member picker now searches the parish register
// rather than one campaign's subscribers, so it needs its own wording. The
// pl_pick_campaign_* pair above is left in place for any other caller.
pl_no_member_selected:    'No member selected',
pl_pick_member_hint:      'Search the register by name, phone or ahadi number.',
pl_refine_search:         'narrow the search to see the rest',
pl_already_subscribed_msg:
  'That member already has a pledge in this campaign. It is open below for the amount to be set.',

// English
pl_change_member: 'Change member',



pl_viewing_member: 'Viewing member',

// ── Payments tab ─────────────────────────────────────────────
py_title:                       'Payments',
py_no_pledge_selected:          'No pledge selected',
py_no_pledge_hint:              'Go to the Pledges tab and click "View payments →" on a pledge.',
py_pending_badge:               '{n} payment(s) awaiting confirmation',
py_record_btn:                  'Record Payment',
py_no_payments:                 'No payments recorded yet.',
py_err_load:                    'Failed to load payments.',
py_err_confirm:                 'Confirmation failed.',
py_err_reject:                  'Rejection failed.',
py_err_delete:                  'Delete failed.',
py_confirm_delete:              'Delete this payment record? This cannot be undone.',
py_col_amount:                  'Amount',
py_col_date:                    'Date',
py_col_method:                  'Method',
py_col_receipt:                 'Receipt',
py_col_status:                  'Status',
py_col_actions:                 'Actions',
py_status_confirmed:            'Confirmed',
py_status_pending_confirmation: 'Awaiting confirmation',
py_status_rejected:             'Rejected',
py_record_title:                'Record Payment',
py_amount:                      'Amount (TZS)',
py_amount_placeholder:          '0',
py_payment_date:                'Payment Date',
py_method:                      'Payment Method',
py_method_cash:                 'Cash',
py_method_bank:                 'Bank Transfer',
py_method_mobile:               'Mobile Money',
py_method_cheque:               'Cheque',
py_receipt:                     'Receipt / Reference No. (optional)',
py_receipt_placeholder:         'e.g. TXN-20260112',
py_notes:                       'Notes (optional)',
py_saving:                      'Saving…',
py_save:                        'Record Payment',
py_err_invalid_amount:          'Enter a valid amount.',
py_err_save:                    'Failed to record payment.',
py_reject_title:                'Reject Payment',
py_reject_body:                 'Provide a reason for rejecting this payment (optional but recommended).',
py_reject_placeholder:          'e.g. Receipt number does not match…',
py_reject_btn:                  'Reject Payment',
py_confirm:                     'Confirm',
py_reject:                      'Reject',
py_delete:                      'Delete',
py_rejection_reason:            'Reason:',

pledges_my: 'My Pledges',
pledges_available: 'Available',

pledges_view_payments: 'View payments',


// Profile page
profile_my_profile: 'My Profile',
profile_add_photo: '+ Add photo',

// Tabs
tab_personal: 'Personal',
tab_family: 'Family',
tab_work: 'Work & Education',
tab_address: 'Address',
tab_spiritual: 'Spiritual',
tab_dependants: 'Dependants',
tab_security: 'Security',

// Personal section
profile_personal_info: 'Personal Information',
profile_full_name: 'Full name',
profile_email_address: 'Email address',
profile_email_placeholder: 'member@example.com',
profile_phone: 'Phone',
profile_phone_placeholder: '+255 700 000 000',
profile_gender: 'Gender',
profile_gender_male: 'Male',
profile_gender_female: 'Female',
profile_dob: 'Date of birth',
profile_place_of_birth: 'Place of birth',
profile_pob_placeholder: 'City or town',
profile_member_since: 'Member since',
profile_member_status: 'Member status',
profile_volunteer: 'Willing to volunteer?',
profile_yes: 'Yes',
profile_no: 'No',
profile_select: '— Select —',

// Member statuses
status_hai: 'Active (Hai)',
status_amehamia: 'Transferred (Amehamia)',
status_amefariki: 'Deceased (Amefariki)',

// CV section
profile_cv_heading: 'CV / Résumé',
profile_cv_replace: 'Replace CV',
profile_cv_upload: 'Upload CV',
profile_cv_uploading: 'Uploading…',
profile_cv_saving: 'Saving…',
profile_cv_uploaded: 'CV uploaded',
profile_cv_view: 'View current CV',
profile_cv_hint: 'PDF or Word · max 10 MB',

// Family section
profile_family_title: 'Family & Marital Status',
profile_marital_status: 'Marital status',
profile_partner_name: 'Partner name',
profile_partner_placeholder: 'Full name of partner',
profile_marriage_type: 'Type of marriage',
profile_marriage_date: 'Marriage date',
profile_marriage_place: 'Marriage place',
profile_marriage_place_placeholder: 'Church or office name',
profile_spouse_name: 'Spouse name',
profile_spouse_phone: 'Spouse phone',

// Marital statuses
marital_ameoa: 'Married — male (Ameoa)',
marital_ameolewa: 'Married — female (Ameolewa)',
marital_hajaoa: 'Single — male (Hajaoa)',
marital_hajaolewa: 'Single — female (Hajaolewa)',
marital_mjane: 'Widowed (Mjane)',
marital_talaka: 'Divorced (Talaka)',
marital_cohabiting: 'Cohabiting (Anaishi na mtu)',
marriage_church: 'Church (Kikristo)',
marriage_civil: 'Civil / Customary (Siya Kikristo)',

// Work section
profile_work_title: 'Work & Education',
profile_occupation: 'Occupation',
profile_occupation_placeholder: 'e.g. Teacher',
profile_workplace: 'Workplace / Employer',
profile_education: 'Highest education',
profile_edu_none: 'None',
profile_edu_primary: 'Primary',
profile_edu_secondary: 'Secondary',
profile_edu_diploma: 'Diploma',
profile_edu_degree: 'Degree',
profile_edu_postgrad: 'Postgraduate',
profile_profession: 'Profession / Field',
profile_profession_placeholder: 'e.g. Engineering',

// Address section
profile_address_title: 'Address & Contact Details',
profile_address_general: 'General address',
profile_street: 'Street / Plot no.',
profile_street_placeholder: 'Plot 12, Uhuru Street',
profile_area_name: 'Area name (Mtaa)',
profile_area_placeholder: 'e.g. Mikocheni',
profile_block_no: 'Block no.',
profile_block_placeholder: 'e.g. B-14',
profile_jumuiya: 'Jumuiya',
profile_jumuiya_placeholder: 'Jumuiya name',
profile_district: 'District',
profile_district_placeholder: 'Kinondoni',
profile_region: 'Region',
profile_region_placeholder: 'Dar es Salaam',
profile_slp: 'P.O. Box (SLP)',
profile_slp_placeholder: 'S.L.P 1234',
profile_postal_code: 'Postal code',
profile_postal_placeholder: '11101',
profile_church_history: 'Church history',
profile_prev_church: 'Previous church',
profile_prev_church_placeholder: 'Name of previous congregation',
profile_neighbour_ref: 'Neighbour member reference',
profile_neighbour_name: 'Neighbour member name',
profile_neighbour_name_placeholder: 'Full name',
profile_neighbour_phone: 'Neighbour member phone',
profile_elder_section: 'Elder / Cell leader',
profile_elder_name: 'Elder name (Mzee wa Kanisa)',
profile_elder_name_placeholder: 'Full name',
profile_elder_phone: 'Elder phone',

// Spiritual section
profile_spiritual_title: 'Spiritual Services (Huduma za Kiroho)',
profile_sacraments: 'Sacraments (Sakramenti)',
profile_baptism_date: 'Baptism date (Tarehe ya Ubatizo)',
profile_confirmation_date: 'Confirmation date (Tarehe ya Kipaimara)',
profile_communion: "Participates in Lord's Supper",
profile_communion_sub: '(Sakramenti ya Meza ya Bwana)',
profile_ministries: 'Ministry involvement (Huduma)',
profile_committees: 'Committee membership (Kamati)',
profile_no_ministries: 'No ministries found.',
profile_no_committees: 'No committees found.',

// Dependants section
profile_dependants_title: 'Dependants',
profile_dependants_hint: 'Add children, elderly relatives, or others under your care.',
profile_dep_name_placeholder: 'Full name *',
profile_dep_relationship: 'Relationship',
profile_dep_child: 'Child',
profile_dep_parent: 'Parent',
profile_dep_sibling: 'Sibling',
profile_dep_other: 'Other',
profile_add_dependant: 'Add dependant',
profile_no_dependants: 'No dependants added yet.',
profile_dep_born: 'Born',
profile_dep_remove_confirm: 'Remove this dependant?',

// Security section
profile_security_title: 'Change Password',
profile_current_password: 'Current password',
profile_new_password: 'New password',
profile_confirm_password: 'Confirm new password',
profile_pw_hint: 'Minimum 8 characters. Use a mix of letters, numbers, and symbols.',
profile_pw_mismatch: 'New passwords do not match.',
profile_pw_tooshort: 'Password must be at least 8 characters.',




    // ── Pledges page header (pg_*) ───────────────────────────────────────
    // ⚠ These existed in sw only, so in English every one of them rendered
    // as its own key: the page header read "pg_title" and the tabs read
    // "pg_tab_campaigns". t() falls back sw → en → THE KEY ITSELF, and the
    // last step is silent, so a missing English string looks like a bug in
    // the page rather than a gap here. Ref: BSS-KKKT-2026-022.
    pg_eyebrow:        'Financial Stewardship',
    pg_title:          'PLEDGES, BUILDING, STEWARDSHIP AND CONTRIBUTIONS',
    pg_subtitle:       'Track pledges, instalment payments and campaign progress for the Yombo congregation.',
    pg_stat_campaigns: 'Active Campaigns',
    pg_stat_members:   'Total Members',
    pg_stat_pledged:   'Total Pledged',
    pg_stat_collected: 'Total Collected',
    pg_stat_rate:      'Collection Rate',
    pg_tab_campaigns:  'Campaigns',
    pg_tab_pledges:    'Pledges',
    pg_tab_payments:   'Payments',
    pg_tab_report:     'Report',
    pg_err_load:       'Failed to load pledge data.',

    // ── Member-facing pledges screen (pledges_*, payment_*, pledge_*) ────
    pledges_target:             'Campaign target',
    pledges_make_pledge:        'Make a Pledge',
    pledges_already_subscribed: 'You are already subscribed to every active campaign.',
    pledges_campaign:           'Campaign',
    pledges_select:             '\u2014 Select \u2014',
    pledges_amount_label:       'My pledge amount (TZS)',
    pledges_how_pay:            'How will I pay?',
    pledges_pay_full:           'Full amount, lump sum',
    pledges_pay_monthly:        'Monthly instalments',
    pledges_pay_weekly:         'Weekly instalments',
    pledges_pay_once:           'One-time gift',
    pledges_note_label:         'Notes (optional)',
    pledges_note_placeholder:   'Anything you would like the church leaders to know\u2026',
    pledges_approval_notice:    'Your pledge goes to the church leaders for approval before it becomes active.',
    pledges_submit:             'Submit Pledge',
    pledges_submitting:         'Submitting\u2026',
    pledges_withdraw_confirm:   'Withdraw this pledge?',
    pledges_withdraw:           'Withdraw',
    pledges_history:            'Payment History',
    pledges_no_payments:        'No payments recorded yet.',
    pledges_total_confirmed:    'Total Confirmed',
    pledges_last_payment:       'Last payment:',
    pledges_pending_notice:     'Awaiting approval from the church leaders.',
    pledges_rejected_notice:    'This pledge was not approved. Please speak to the church leadership.',
    pledges_pledge:             'pledge',
    pledges_pledged:            'Pledged',
    pledges_paid:               'Paid',
    pledges_balance:            'Balance',
    pledges_no_pledges:         'No pledges yet',
    pledges_no_pledges_sub:     'Join a campaign to start giving',
    pledges_browse:             'Browse Campaigns',
    pledges_available_notice:   'Your pledge will be sent to the church leaders for approval.',
    pledges_all_subscribed:     'You are subscribed to every active campaign.',
    pledges_no_campaigns:       'No campaigns are running at the moment.',
    pledges_eyebrow:            'My Giving',
    pledges_title:              'My Offerings and Pledges',
    pledges_subtitle:           'Track your pledges and payment progress',
    pledges_active:             'Active',
    pledges_total_pledged:      'Total Pledged',
    pledges_total_paid:         'Total Paid',

    payment_confirmed: 'Confirmed',
    payment_pending:   'Pending',
    payment_rejected:  'Rejected',

    pledge_annual:   'Annual',
    pledge_monthly:  'Monthly',
    pledge_weekly:   'Weekly',
    pledge_one_time: 'One-time',

    // Used by the NoAccess panel in app/dashboard/pledges/page.jsx. These
    // were in NEITHER block, so the panel told people "pg_no_access_title"
    // in both languages.
    // Year filter (BSS-KKKT-2026-023)
    // ── Pledge editing (BSS-KKKT-2026-025 / 026) ─────────────────────────
    // pl_all_campaigns was already missing from BOTH blocks, so the campaign
    // filter on the Pledges tab rendered the literal "pl_all_campaigns".
    pl_all_campaigns:  'All campaigns',
    pl_edit_amount:    'Edit amount',
    pl_set_amount:     'Set amount',
    pl_amount_saved:   'Pledge amount saved.',
    pl_no_amount_set:  'Not set',
    pl_no_amount_hint: 'Subscribed, no amount stated yet.',
    pl_staged_notice:  'Awaiting authorisation',
    pl_edit_blocked:   'Decide the pending amount first',
    pg_year:      'Year',
    pg_all_years: 'All years',
    pg_no_year_campaigns:   'No campaigns have been opened for {year}.',
    pg_show_other_years:    'Show {years}',
    pg_show_this_year_only: 'Show {year} only',
    // ── Member SMS (BSS-KKKT-2026-041) ───────────────────────────────────
    sms_button:        'SMS',
    sms_title:         'Send a message about these pledges',
    sms_template:      'Message',
    sms_message:       'What will be sent',
    sms_will_go_to:    'Goes to',
    sms_unreachable:   'No usable mobile number on this record, so nothing can be sent.',
    sms_last_sent:     'Already sent',
    sms_failed_short:  'failed',
    sms_characters:    'characters',
    sms_part_one:      'SMS',
    sms_part_many:     'SMS',
    sms_left_in_part:  'left in this one',
    sms_edited:        'edited',
    sms_non_gsm:       'Costs more because of',
    sms_non_gsm_hint:  'one character outside the GSM alphabet drops the limit from 160 to 70 per part.',
    sms_too_long:      'Too long. The limit is this many parts',
    sms_send:          'Send',
    sms_sending:       'Sending...',
    sms_sent:          'Message sent.',
    sms_err_load:      'Could not prepare the message.',
    sms_err_send:      'The message was not sent.',
    pg_no_access_title: 'No access to this section',
    pg_no_access_body:  'Your role does not include offerings and pledges.',
  },

  sw: {
    // ── Nav ──────────────────────────────────────────────────────
    dashboard:      'Dashibodi',
    members:        'Washarika',
    groups:         'Vikundi',
    announcements:  'Matangazo',
    settings:       'Mipangilio',
    logout:         'Toka',
  

// Swahili
tab_upload: "Pakia",
pledges_view_payments: 'Angalia malipo',

    // ── Auth ─────────────────────────────────────────────────────
    login:          'Ingia',
    register:       'Jisajili',
    email:          'Anwani ya Barua Pepe',
    password:       'Nywila',
    full_name:      'Jina Kamili',
    phone:          'Nambari ya Simu',
    welcome_back:   'Karibu tena',
    sign_in_to:     'Ingia kwenye mfumo wa kanisa',
    no_account:     'Huna akaunti?',
    have_account:   'Una akaunti tayari?',

    /* Mirrors the English block above — see the note there. */
    otp_help_title:   'Unapata shida kupata akaunti?',
    otp_help_body:    'Unaweza kujisajili kwa nambari ya simu ambayo usharika '
                      + 'umeiandika kwa jina lako pekee. Kama haifanyi kazi, '
                      + 'huenda ofisi ina nambari tofauti, au bado hujaandikwa '
                      + 'kwenye daftari. Weka namba yako ya ahadi nasi '
                      + 'tutakueleza ni lipi. Tafadhali fika ofisi ya usharika '
                      + 'kuhakiki nambari yako au kuandikishwa.',
    otp_not_in_register_title: 'Nambari hii haipo kwenye daftari la usharika',
    otp_not_in_register_body:  'Huenda bado hujasajiliwa, au nambari '
                      + 'iliyoandikwa kwa jina lako ni tofauti na hii. '
                      + 'Tafadhali fika ofisi ya usharika kuhakiki nambari '
                      + 'yako au kujisajili. Wazee wa jumuiya yako pia '
                      + 'wanaweza kuthibitisha nambari iliyoandikwa.',
    /* Mirrors the English block — see the note there. */
    otp_ahadi_label:  'Namba ya ahadi',
    otp_ahadi_hint:   'Iko kwenye kadi yako ya ahadi. Inatusaidia kukueleza '
                      + 'hasa tatizo ni nini kama kuingia kutashindikana.',
    /* Mirrors the English block — see the note there. */
    otp_mismatch_title: 'Hivi viwili havilingani kwenye kumbukumbu zetu',
    otp_mismatch_body:  'Namba ya ahadi na nambari ya simu ulizoweka '
                      + 'hazilingani kwenye kumbukumbu zetu. Huenda nambari '
                      + 'tuliyonayo imepitwa na wakati, au namba ya ahadi si '
                      + 'yako. Piga simu kwa Tehama hapa chini watahakiki.',
    otp_unregistered_title: 'Bado hujaandikwa kwenye daftari la usharika',
    otp_unregistered_body:  'Tafadhali fika ofisi ya usharika ili uandikishwe '
                      + 'kwanza. Baada ya ofisi kukuandika, ingia kwa nambari '
                      + 'ya simu waliyoiandika.',
    otp_call_tehama:  'Unapata shida kuingia? Piga simu kwa Tehama',

    otp_account_pending_title: 'Akaunti yako inasubiri idhini',
    otp_account_pending_body:  'Nambari yako ipo kwenye daftari. Kiongozi bado '
                      + 'anapaswa kuidhinisha akaunti kabla hujaingia.',
    parish_office:    'Ofisi ya usharika',

    // ── Roles ────────────────────────────────────────────────────
    pastor:         'Mchungaji',
    elder:          'Mzee',
    group_leader:   'Kiongozi wa Kikundi',
    member:         'Msharika',

    // ── Dashboard overview ───────────────────────────────────────
    total_members:        'Jumla ya Washarika',
    active_members:       'Washarika Wanaofanya Kazi',
    total_groups:         'Vikundi',
    recent_announcements: 'Matangazo ya Hivi Karibuni',

    // ── Announcements ────────────────────────────────────────────
    new_announcement: 'Tangazo Jipya',
    title_english:    'Kichwa (Kiingereza)',
    title_swahili:    'Kichwa (Kiswahili)',
    body_english:     'Ujumbe (Kiingereza)',
    body_swahili:     'Ujumbe (Kiswahili)',
    broadcast_to:     'Tuma kwa',
    entire_church:    'Kanisa Lote',
    my_group:         'Kikundi Changu Tu',
    publish:          'Chapisha',
    posted_by:        'Imetumwa na',

    // ── Members ──────────────────────────────────────────────────
    add_member:    'Ongeza Msharika',
    deactivate:    'Lemaza',
    activate:      'Wezesha',
    delete_member: 'Ondoa Msharika',
    assign_group:  'Weka Kikundi',
    member_since:  'Msharika tangu',

    // ── Groups ───────────────────────────────────────────────────
    new_group:     'Kikundi Kipya',
    group_type:    'Aina ya Kikundi',
    group_name_en: 'Jina la Kikundi (Kiingereza)',
    group_name_sw: 'Jina la Kikundi (Kiswahili)',
    members_count: 'Washarika',

    // ── Common actions ───────────────────────────────────────────
    save:           'Hifadhi',
    cancel:         'Ghairi',
    delete:         'Futa',
    edit:           'Hariri',
    loading:        'Inapakia...',
    no_data:        'Hakuna kitu hapa bado',
    confirm_delete: 'Una uhakika unataka kufuta hii?',
    search:         'Tafuta...',
    active:         'Hai',
    inactive:       'Si Hai',
    all:            'Yote',
    church:         'Kanisa',
    clear:          'Futa Orodha',
    reset:          'Upya',
    view:           'Angalia',
    open:           'Fungua',
    sending:        'Inatuma…',

    // ── Sunday Operations Dashboard ──────────────────────────────
    it_team:         'Timu ya IT ya Kanisa',
    dashboard_title: 'Dashibodi ya Kanisa',

    // Tabs
    tab_channel:   'Takwimu za Channel',
    tab_checklist: 'Orodha ya Jumapili',
    tab_whatsapp:  'WhatsApp',

    // Status
    live_now:      'LIVE',
    offline:       'Nje ya Mtandao',
    watching:      'wanaangalia',
    stream_status: 'Hali ya Mtiririko',
    open_stream:   'Fungua Mtiririko',
    stats_updated: 'Takwimu zimesasishwa',
    updated:       'Imesasishwa',

    // Channel stats
    subscribers:      'Wafuatao',
    total_views:      'Jumla ya Mionekano',
    watch_hours_12m:  'Masaa ya Kutazama (Miezi 12)',
    videos_published: 'Video Zilizochapishwa',
    videos:           'Video',
    target:           'Lengo',
    ypp_tracker:      'Ufuatiliaji wa Sifa za YPP',
    met:              'Imefikiwa',
    oauth_needed:     'Usanidi wa OAuth2 unahitajika',
    oauth_run:        'Endesha',
    setup_needed:     'Usanidi unahitajika',
    api_error:        'Hitilafu ya API',
    quick_stats:      'Takwimu za Haraka',
    recent_uploads:   'Mauploadi ya Hivi Karibuni',
    no_videos_yet:    'Hakuna video zilizopakiwa bado',
    views:            'mionekano',
    likes:            'kupenda',

    // Relative time
    today:     'Leo',
    yesterday: 'Jana',
    days_ago:  ' siku zilizopita',
    weeks_ago: ' wiki zilizopita',

    // Checklist
    service_readiness: 'Utayari wa Ibada',
    readiness:         'Utayari',
    tasks_done:        'kazi zimekamilika',
    all_checks_done:   'Orodha yote imekamilika — tayari kwenda moja kwa moja!',
    items_remaining:   'vipengele vilivyobaki',

    // Checklist sections
    section_pre_stream:  'Maandalizi ya Awali',
    section_go_live:     'Anza Mtiririko',
    section_during:      'Wakati wa Ibada',
    section_post_stream: 'Baada ya Mtiririko',

    // Checklist items — Pre-Stream
    check_gmail:       'Ingia kwenye akaunti ya Gmail ya kanisa',
    check_obs_open:    'Fungua OBS Studio kwenye kompyuta ya mtiririko',
    check_stream_key:  'Bandika ufunguo wa mtiririko wa YouTube kwenye OBS',
    check_scene_check: 'Thibitisha mandhari: Kamera, Shiriki Skrini, Bumper',
    check_audio_check: 'Viwango vya sauti vimekaguliwa (Kiolesura cha Focusrite)',
    check_camera1:     'Kamera 1 (kuu) imewashwa na imewekwa vizuri',
    check_camera2:     'Kamera 2 (pana) imewashwa na imewekwa vizuri',
    check_wireless:    'Mtumaji/mpokeaji bila waya wameunganishwa',
    check_internet:    'Muunganisho wa intaneti umethibitishwa (fiber/hotspot)',
    check_backup_rec:  'Kadi za SD zimewekwa na kurekodi kumeanzishwa (nakala rudufu)',

    // Checklist items — Go Live
    check_yt_dashboard:  'Fungua YouTube Studio → Enda Live',
    check_schedule_set:  'Kichwa cha mtiririko na picha ya kuvutia imewekwa',
    check_obs_start:     'OBS: Anza Kutiririka',
    check_preview_check: 'Angalia hakikisho la YouTube — video na sauti sawa',
    check_chat_pinned:   'Bana maelezo ya kutoa sadaka kwenye mazungumzo ya moja kwa moja (M-Pesa/Airtel)',
    check_announce:      'Wajulishe mchungaji/mshereheshaji: mtiririko unaendelea',

    // Checklist items — During Service
    check_monitor_chat:     'Fuatilia mazungumzo ya moja kwa moja (tenga msharika 1)',
    check_camera_switch:    'Badilisha kamera wakati wa mahubiri/ibada',
    check_copyright_watch:  'Angalia muziki wenye hakimiliki — zima sauti ikiwa inahitajika',
    check_internet_monitor: 'Angalia utulivu wa intaneti kila dakika 15',
    check_super_thanks:     'Jibu Super Thanks kwenye mazungumzo',

    // Checklist items — Post-Stream
    check_obs_stop:       'OBS: Simama Kutiririka',
    check_end_stream:     'Maliza mtiririko wa moja kwa moja kwenye YouTube Studio',
    check_backup_copy:    'Nakili rekodi za kadi za SD kwenye SSD ya nje',
    check_upload_edit:    'Pakia rekodi iliyohaririwa ndani ya masaa 24',
    check_title_tags:     'Ongeza kichwa kilichoboreshwa, maelezo na lebo',
    check_whatsapp_share: 'Shiriki kiungo cha video kwenye vikundi vya WhatsApp vya kanisa',
    check_analytics:      'Rekodi mionekano na muda wa kutazama kwenye laha ya ufuatiliaji',

    // ── WhatsApp tab ─────────────────────────────────────────────
    wa_stream_detected:          'Mtiririko umegunduliwa',
    wa_no_stream:                'Hakuna mtiririko unaoendelea',
    wa_auto_details:             'Arifa ya moja kwa moja itatumia maelezo ya mtiririko wa sasa kiotomatiki.',
    wa_fill_manual:              'Jaza maelezo hapa chini kutuma arifa ya mkono.',
    wa_manual_details:           'Maelezo ya Arifa ya Mkono',
    wa_stream_title_label:       'Kichwa cha Mtiririko / Video',
    wa_stream_title_placeholder: 'mfano: Ibada ya Jumapili — 25 Machi 2025',
    wa_url_label:                'Kiungo cha YouTube',
    wa_send_live:                'Tuma Arifa ya Moja kwa Moja',
    wa_send_test:                'Tuma Ujumbe wa Majaribio',
    wa_preview:                  'Hakikisho la Ujumbe',
    wa_send_log:                 'Kumbukumbu ya Kutuma',
    wa_live_notif:               'Arifa ya moja kwa moja',
    wa_test_msg:                 'Ujumbe wa majaribio',
    wa_sent_to:                  'Imetumwa kwa',
    wa_recipients:               'wapokeaji',
    wa_test_delivered:           'Majaribio yametolewa',
    wa_default_title:            'Ibada ya Jumapili',

        // ── Pledges tab ──────────────────────────────────────────────
    pl_title:                 'Ahadi',
    pl_subscription_one:      'usajili',
    pl_subscription_many:     'usajili',
    pl_select_member:         'Chagua msharika kuona ahadi zake.',
    pl_empty_title:           'Hakuna usajili wa ahadi bado',
    pl_empty_cta:             'Jiandikishe kwenye kampeni',
 
    pl_status_active:         'Hai',
    pl_status_pending:        'Inasubiri idhini',
    pl_status_rejected:       'Imekataliwa',
    pl_status_inactive:       'Si Hai',
 
    pl_paid:                  'Imelipwa',
    pl_pledged:               'Iliyoahidiwa',
    pl_fulfilled:             'imetimizwa',
    pl_subscribed:            'Alijiandikisha',
    pl_last_payment:          'Malipo ya mwisho',
    pl_view_payments:         'Angalia malipo →',
    pl_approve:               'Idhinisha',
    pl_reject:                'Kataa',
    pl_remove:                'Ondoa',
    pl_confirm_remove:        'Ondoa usajili huu wa ahadi?',
 
    pl_subscribe_title:       'Jiandikishe kwenye Kampeni',
    pl_subscribe:             'Jiandikishe',
    pl_subscribing:           'Inasajili…',
    pl_campaign:              'Kampeni',
    pl_select_campaign:       '— Chagua kampeni —',
    pl_no_campaigns_available:'Hakuna kampeni zilizo wazi kwa msharika huyu.',
    pl_amount:                'Kiasi cha Ahadi',
    pl_amount_placeholder:    'mfano: 500,000',
    pl_type:                  'Aina ya Ahadi',
    pl_type_annual:           'Ya mwaka (mkupuo)',
    pl_type_monthly:          'Awamu za kila mwezi',
    pl_type_weekly:           'Awamu za kila wiki',
    pl_type_one_time:         'Zawadi ya mara moja',
    pl_type_short_annual:     'Ya mwaka',
    pl_type_short_monthly:    'Kila mwezi',
    pl_type_short_weekly:     'Kila wiki',
    pl_type_short_one_time:   'Mara moja',
    pl_notes:                 'Maelezo (si lazima)',
    pl_notes_placeholder:     'Maelezo yoyote kuhusu ahadi hii…',

    pledges_my: 'Ahadi Zangu',
pledges_available: 'Zinazopatikana',
 
    pl_err_select_campaign:   'Chagua kampeni.',
    pl_err_invalid_amount:    'Weka kiasi sahihi cha ahadi.',
    pl_err_subscribe:         'Imeshindwa kusajili. Tafadhali jaribu tena.',
    pl_err_load:              'Imeshindwa kupakia ahadi.',
    pl_err_action:            'Kitendo kimeshindwa.',
    pl_err_delete:            'Kufuta kumeshindwa.',

     cp_new_campaign:          'Kampeni Mpya',
    cp_campaign_one:          'kampeni',
    cp_campaign_many:         'kampeni',
    cp_all_years:             'Miaka yote',
    cp_all_scopes:            'Ngazi zote',
    cp_scope_church:          'Kanisa lote',
    cp_scope_group:           'Kikundi',
    cp_scope_member:          'Msharika',
cp_err_scope_unavailable: 'Aina hiyo haiwezi kutengenezwa kwa fomu hii bado.',
cp_scope_none_available:
  'Ruhusa yako inahusu jumuiya yako pekee, na fomu hii bado haiwezi kuchagua jumuiya ya kampeni. Muombe Fedha na Mipango au Tehama waitengeneze.',
cp_fixed_after_create:    'Aina na mwaka haviwezi kubadilika baada ya kampeni kuanzishwa.',
    cp_group:                 'Kikundi',
    cp_members:               'Washarika',
    cp_collected:             'Zilizokusanywa',
    cp_pledged:               'Zilizoahidiwa',
    cp_expand:                'Panua',
    cp_view_pledges:          'Angalia Ahadi',
    cp_created_by:            'Imeundwa na',
    cp_empty_title:           'Hakuna kampeni zilizopatikana',
    cp_empty_body:            'Badilisha vichujio au unda kampeni mpya ya ahadi.',
 
    cp_new_title:             'Kampeni Mpya ya Ahadi',
    cp_new_subtitle:          'Unda kampeni mpya ya ahadi',
    cp_edit_title:            'Hariri Kampeni',
    cp_editing:               'Unahariri: {name}',
    cp_name:                  'Jina la Kampeni',
    cp_name_placeholder:      'mfano: Jengo 2026',
    cp_pledge_type:           'Aina ya Ahadi',
    cp_select_type:           'Chagua aina…',
    cp_year:                  'Mwaka',
    cp_scope:                 'Ngazi',
    cp_target:                'Kiasi Lengwa (TShs) — si lazima',
    cp_start_date:            'Tarehe ya Kuanza',
    cp_end_date:              'Tarehe ya Kumaliza',
    cp_description:           'Maelezo — si lazima',
    cp_description_placeholder:'Maelezo mafupi ya kampeni hii…',
    cp_saving:                'Inahifadhi…',
    cp_save_changes:          'Hifadhi Mabadiliko',
    cp_create:                'Unda Kampeni',
 
    cp_deactivate:            'Zima',
    cp_deactivate_title:      'Zima Kampeni?',
    cp_deactivate_body:       'itazimwa. Ahadi zilizopo na historia ya malipo vitahifadhiwa.',
    cp_deactivate_pledges:    'Kampeni hii ina ahadi {n} za washarika.',
    cp_deactivating:          'Inazima…',
 
    cp_toast_created:         'Kampeni "{name}" imeundwa.',
    cp_toast_updated:         'Kampeni "{name}" imesasishwa.',
    cp_toast_deactivated:     '"{name}" imezimwa.',
    cp_toast_affected:        '(ahadi {n} zimeathirika)',
 
    cp_err_name:              'Jina la kampeni linahitajika.',
    cp_err_type:              'Aina ya ahadi inahitajika.',
    cp_err_year:              'Mwaka unahitajika.',
    cp_err_save:              'Kuhifadhi kumeshindwa.',
    cp_err_delete:            'Kufuta kumeshindwa.',
    pl_pick_member:        'Chagua Msharika',
pl_err_load_members:   'Imeshindwa kupakia washarika.',
pl_no_members_found:   'Hakuna washarika waliopatikana.',


rp_title:            'Ripoti ya Ahadi',
rp_export_csv:       'Hamisha CSV',
rp_all_campaigns:    'Kampeni zote',
rp_all_groups:       'Vikundi vyote',
rp_all_statuses:     'Hali zote',
rp_total_pledged:    'Jumla Iliyoahidiwa',
rp_total_paid:       'Jumla Iliyolipwa',
rp_outstanding:      'Iliyobaki',
rp_overall_progress: 'Maendeleo ya Jumla',
rp_pledges:          'ahadi',
rp_fulfilled:        'imetimizwa',
rp_remaining:        'iliyobaki',
rp_active_campaigns: 'kampeni zinazoendelea',
rp_no_data:          'Hakuna data kwa vichujio vilivyochaguliwa.',
rp_col_member:       'Msharika',
rp_col_group:        'Kikundi',
rp_col_campaign:     'Kampeni',
rp_col_type:         'Aina',
rp_col_pledged:      'Iliyoahidiwa',
rp_col_paid:         'Imelipwa',
rp_col_balance:      'Salio',
rp_col_progress:     'Maendeleo',

// ── Page (page.jsx) ──────────────────────────────────────────
pg_eyebrow:           'Uwakili wa Fedha',
pg_title:             'AHADI, JENGO, UWAKILI NA MICHANGO',
pg_subtitle:          'Fuatilia ahadi, malipo ya awamu, na utekelezaji wa kampeni kwa mkutano wa Yombo.',
pg_stat_campaigns:    'Kampeni Zinazoendelea',
pg_stat_members:      'Jumla ya Ahadi',
pg_stat_pledged:      'Jumla Iliyoahidiwa',
pg_stat_collected:    'Jumla Iliyokusanywa',
pg_stat_rate:         'Kiwango cha Ukusanyaji',
pg_tab_campaigns:     'Kampeni',
pg_tab_pledges:       'Ahadi',
pg_tab_payments:      'Malipo',
pg_tab_report:        'Ripoti',
pg_err_load:          'Imeshindwa kupakia data ya ahadi.',
pledges_target:      'Lengo la kampeni',
pledges_make_pledge: 'Weka Ahadi',

pl_pick_campaign_first:   'Chagua kampeni kwanza',
pl_pick_campaign_hint:    'Chagua kampeni hapo juu ili uone washirika wake.',
pl_select_campaign_first: 'Chagua kampeni...',
pl_filter_campaign:       'Kampeni',
pl_search_member:         'Tafuta kwa jina, simu au namba ya ahadi...',
pl_no_member_selected:    'Hakuna msharika aliyechaguliwa',
pl_pick_member_hint:      'Tafuta kwenye daftari kwa jina, simu au namba ya ahadi.',
pl_refine_search:         'punguza utafutaji ili kuona wengine',
pl_already_subscribed_msg:
  'Msharika huyo tayari ana ahadi katika kampeni hii. Imefunguliwa hapa chini ili kuweka kiasi.',
pl_viewing_member: 'Anaangaliwa',

pl_change_member: 'Badilisha msharika',

// sw translations — pledges_* keys missing from sw block
pledges_already_subscribed: 'Umesajiliwa tayari kwenye kampeni zote zinazofanya kazi.',
pledges_campaign:         'Kampeni',
pledges_select:           '— Chagua —',
pledges_amount_label:     'Kiasi changu cha ahadi (TZS)',
pledges_how_pay:          'Nitalipaje?',
pledges_pay_full:         'Kiasi chote kwa mkupuo',
pledges_pay_monthly:      'Awamu za kila mwezi',
pledges_pay_weekly:       'Awamu za kila wiki',
pledges_pay_once:         'Zawadi ya mara moja',
pledges_note_label:       'Maelezo (si lazima)',
pledges_note_placeholder: 'Maelezo yoyote kwa viongozi wa kanisa…',
pledges_approval_notice:  'Ahadi yako itatumwa kwa viongozi wa kanisa kwa idhini kabla ya kuonekana kama hai.',
pledges_submit:           'Wasilisha Ahadi',
pledges_submitting:       'Inawasilisha…',
pledges_withdraw_confirm: 'Futa ahadi hii?',
pledges_withdraw:         'Futa',
pledges_history:          'Historia ya Malipo',
pledges_no_payments:      'Hakuna malipo yaliyorekodiwa bado.',
pledges_total_confirmed:  'Jumla Iliyothibitishwa',
pledges_last_payment:     'Malipo ya mwisho:',
pledges_pending_notice:   'Inasubiri idhini kutoka kwa viongozi wa kanisa.',
pledges_rejected_notice:  'Ahadi hii haikuidhinishwa. Wasiliana na uongozi wa kanisa.',
pledges_pledge:           'ahadi',
pledges_pledged:          'Iliyoahidiwa',
pledges_paid:             'Imelipwa',
pledges_balance:          'Salio',
pledges_no_pledges:       'Hakuna ahadi bado',
pledges_no_pledges_sub:   'Jiunge na kampeni ili kuanza kutoa mchango',
pledges_browse:           'Tazama Kampeni',
pledges_available_notice: 'Ahadi yako itapelekwa kwa viongozi wa kanisa kwa idhini.',
pledges_all_subscribed:   'Umejisajili kwa kampeni zote zinazoendelea.',
pledges_no_campaigns:     'Hakuna kampeni zinazoendelea sasa hivi.',
payment_confirmed:        'Imethibitishwa',
payment_pending:          'Inasubiri',
payment_rejected:         'Imekataliwa',
pledge_annual:            'Ya mwaka',
pledge_monthly:           'Kila mwezi',
pledge_weekly:            'Kila wiki',
pledge_one_time:          'Mara moja',
pledges_eyebrow:          'Mchango Wangu',
pledges_title:            'Sadaka na Ahadi Zangu',
pledges_subtitle:         'Fuatilia ahadi na maendeleo ya malipo',
pledges_active:           'Zinazofanya Kazi',
pledges_total_pledged:    'Jumla Ahadi',
pledges_total_paid:       'Jumla Iliyolipwa',

// ── Payments tab ─────────────────────────────────────────────
py_title:                       'Malipo',
py_no_pledge_selected:          'Hakuna ahadi iliyochaguliwa',
py_no_pledge_hint:              'Nenda kwenye kichupo cha Ahadi na bonyeza "Angalia malipo →" kwenye ahadi.',
py_pending_badge:               'Malipo {n} yanasubiri uthibitisho',
py_record_btn:                  'Rekodi Malipo',
py_no_payments:                 'Hakuna malipo yaliyorekodiwa bado.',
py_err_load:                    'Imeshindwa kupakia malipo.',
py_err_confirm:                 'Uthibitisho umeshindwa.',
py_err_reject:                  'Kukataa kumeshindwa.',
py_err_delete:                  'Kufuta kumeshindwa.',
py_confirm_delete:              'Futa rekodi hii ya malipo? Haitaweza kurudishwa.',
py_col_amount:                  'Kiasi',
py_col_date:                    'Tarehe',
py_col_method:                  'Njia',
py_col_receipt:                 'Risiti',
py_col_status:                  'Hali',
py_col_actions:                 'Vitendo',
py_status_confirmed:            'Imethibitishwa',
py_status_pending_confirmation: 'Inasubiri uthibitisho',
py_status_rejected:             'Imekataliwa',
py_record_title:                'Rekodi Malipo',
py_amount:                      'Kiasi (TZS)',
py_amount_placeholder:          '0',
py_payment_date:                'Tarehe ya Malipo',
py_method:                      'Njia ya Malipo',
py_method_cash:                 'Taslimu',
py_method_bank:                 'Uhamisho wa Benki',
py_method_mobile:               'Pesa za Simu',
py_method_cheque:               'Hundi',
py_receipt:                     'Namba ya Risiti (hiari)',
py_receipt_placeholder:         'mfano: TXN-20260112',
py_notes:                       'Maelezo (hiari)',
py_saving:                      'Inahifadhi…',
py_save:                        'Hifadhi Malipo',
py_err_invalid_amount:          'Ingiza kiasi sahihi.',
py_err_save:                    'Imeshindwa kuhifadhi malipo.',
py_reject_title:                'Kataa Malipo',
py_reject_body:                 'Toa sababu ya kukataa malipo haya (hiari lakini inashauriwa).',
py_reject_placeholder:          'mfano: Namba ya risiti haifanani…',
py_reject_btn:                  'Kataa Malipo',
py_confirm:                     'Thibitisha',
py_reject:                      'Kataa',
py_delete:                      'Futa',
py_rejection_reason:            'Sababu:',

// ── Page (page.jsx) ──────────────────────────────────────────


profile_my_profile: 'Wasifu Wangu',
profile_add_photo: '+ Ongeza picha',

tab_personal: 'Binafsi',
tab_family: 'Familia',
tab_work: 'Kazi na Elimu',
tab_address: 'Anwani',
tab_spiritual: 'Kiroho',
tab_dependants: 'Wategemezi',
tab_security: 'Usalama',

profile_personal_info: 'Taarifa za Kibinafsi',
profile_full_name: 'Jina kamili',
profile_email_address: 'Anwani ya barua pepe',
profile_email_placeholder: 'msharika@mfano.com',
profile_phone: 'Simu',
profile_phone_placeholder: '+255 700 000 000',
profile_gender: 'Jinsia',
profile_gender_male: 'Mme',
profile_gender_female: 'Mke',
profile_dob: 'Tarehe ya kuzaliwa',
profile_place_of_birth: 'Mahali pa kuzaliwa',
profile_pob_placeholder: 'Mji au kijiji',
profile_member_since: 'Msharika tangu',
profile_member_status: 'Hali ya uanachama',
profile_volunteer: 'Uko tayari kujitolea?',
profile_yes: 'Ndiyo',
profile_no: 'Hapana',
profile_select: '— Chagua —',

status_hai: 'Hai',
status_amehamia: 'Amehamia',
status_amefariki: 'Amefariki',

profile_cv_heading: 'CV / Wasifu wa Kazi',
profile_cv_replace: 'Badilisha CV',
profile_cv_upload: 'Pakia CV',
profile_cv_uploading: 'Inapakia…',
profile_cv_saving: 'Inahifadhi…',
profile_cv_uploaded: 'CV imepakiwa',
profile_cv_view: 'Angalia CV ya sasa',
profile_cv_hint: 'PDF au Word · hadi MB 10',

profile_family_title: 'Familia na Hali ya Ndoa',
profile_marital_status: 'Hali ya ndoa',
profile_partner_name: 'Jina la mwenzi',
profile_partner_placeholder: 'Jina kamili la mwenzi',
profile_marriage_type: 'Aina ya ndoa',
profile_marriage_date: 'Tarehe ya ndoa',
profile_marriage_place: 'Mahali pa ndoa',
profile_marriage_place_placeholder: 'Jina la kanisa au ofisi',
profile_spouse_name: 'Jina la mwenza',
profile_spouse_phone: 'Simu ya mwenza',

marital_ameoa: 'Ameoa',
marital_ameolewa: 'Ameolewa',
marital_hajaoa: 'Hajaoa',
marital_hajaolewa: 'Hajaolewa',
marital_mjane: 'Mjane',
marital_talaka: 'Talaka',
marital_cohabiting: 'Anaishi na mtu',
marriage_church: 'Kikristo',
marriage_civil: 'Siya Kikristo',

profile_work_title: 'Kazi na Elimu',
profile_occupation: 'Kazi',
profile_occupation_placeholder: 'mfano: Mwalimu',
profile_workplace: 'Mwajiri / Mahali pa kazi',
profile_education: 'Elimu ya juu zaidi',
profile_edu_none: 'Hakuna',
profile_edu_primary: 'Msingi',
profile_edu_secondary: 'Sekondari',
profile_edu_diploma: 'Stashahada',
profile_edu_degree: 'Shahada',
profile_edu_postgrad: 'Uzamili',
profile_profession: 'Taaluma / Fani',
profile_profession_placeholder: 'mfano: Uhandisi',

profile_address_title: 'Anwani na Mawasiliano',
profile_address_general: 'Anwani ya jumla',
profile_street: 'Mtaa / Nambari ya kiwanja',
profile_street_placeholder: 'Kiwanja 12, Mtaa wa Uhuru',
profile_area_name: 'Jina la mtaa',
profile_area_placeholder: 'mfano: Mikocheni',
profile_block_no: 'Nambari ya block',
profile_block_placeholder: 'mfano: B-14',
profile_jumuiya: 'Jumuiya',
profile_jumuiya_placeholder: 'Jina la jumuiya',
profile_district: 'Wilaya',
profile_district_placeholder: 'Kinondoni',
profile_region: 'Mkoa',
profile_region_placeholder: 'Dar es Salaam',
profile_slp: 'Sanduku la posta (S.L.P)',
profile_slp_placeholder: 'S.L.P 1234',
profile_postal_code: 'Nambari ya posta',
profile_postal_placeholder: '11101',
profile_church_history: 'Historia ya kanisa',
profile_prev_church: 'Kanisa la awali',
profile_prev_church_placeholder: 'Jina la kongregesheni ya awali',
profile_neighbour_ref: 'Msharika jirani (marejeo)',
profile_neighbour_name: 'Jina la msharika jirani',
profile_neighbour_name_placeholder: 'Jina kamili',
profile_neighbour_phone: 'Simu ya msharika jirani',
profile_elder_section: 'Mzee wa Kanisa',
profile_elder_name: 'Jina la Mzee wa Kanisa',
profile_elder_name_placeholder: 'Jina kamili',
profile_elder_phone: 'Simu ya mzee',

profile_spiritual_title: 'Huduma za Kiroho',
profile_sacraments: 'Sakramenti',
profile_baptism_date: 'Tarehe ya Ubatizo',
profile_confirmation_date: 'Tarehe ya Kipaimara',
profile_communion: 'Ashiriki Sakramenti ya Meza ya Bwana',
profile_communion_sub: '(Sakramenti ya Meza ya Bwana)',
profile_ministries: 'Huduma (Ministries)',
profile_committees: 'Kamati',
profile_no_ministries: 'Hakuna huduma zilizopatikana.',
profile_no_committees: 'Hakuna kamati zilizopatikana.',

profile_dependants_title: 'Wategemezi',
profile_dependants_hint: 'Ongeza watoto, wazee, au wengine wanaotegemea.',
profile_dep_name_placeholder: 'Jina kamili *',
profile_dep_relationship: 'Uhusiano',
profile_dep_child: 'Mtoto',
profile_dep_parent: 'Mzazi',
profile_dep_sibling: 'Ndugu',
profile_dep_other: 'Mwingine',
profile_add_dependant: 'Ongeza mtegemezi',
profile_no_dependants: 'Hakuna wategemezi waliongezwa bado.',
profile_dep_born: 'Alizaliwa',
profile_dep_remove_confirm: 'Ondoa mtegemezi huyu?',

profile_security_title: 'Badilisha Nywila',
profile_current_password: 'Nywila ya sasa',
profile_new_password: 'Nywila mpya',
profile_confirm_password: 'Thibitisha nywila mpya',
profile_pw_hint: 'Herufi 8 au zaidi. Tumia mchanganyiko wa herufi, nambari, na alama.',
profile_pw_mismatch: 'Nywila mpya hazifanani.',
profile_pw_tooshort: 'Nywila lazima iwe na herufi 8 au zaidi.',


    // Used by the NoAccess panel in app/dashboard/pledges/page.jsx — missing
    // from both blocks, so it rendered as its own key. BSS-KKKT-2026-022.
    // Year filter (BSS-KKKT-2026-023)
    // ── Pledge editing (BSS-KKKT-2026-025 / 026) ─────────────────────────
    pl_all_campaigns:  'Kampeni zote',
    pl_edit_amount:    'Badilisha kiasi',
    pl_set_amount:     'Weka kiasi',
    pl_amount_saved:   'Kiasi cha ahadi kimehifadhiwa.',
    pl_no_amount_set:  'Hakijawekwa',
    pl_no_amount_hint: 'Amejiandikisha, bado hajaweka kiasi.',
    pl_staged_notice:  'Inasubiri idhini',
    pl_edit_blocked:   'Amua kuhusu kiasi kinachosubiri kwanza',
    pg_year:      'Mwaka',
    pg_all_years: 'Miaka yote',
    pg_no_year_campaigns:   'Hakuna kampeni zilizofunguliwa kwa mwaka {year}.',
    pg_show_other_years:    'Onyesha {years}',
    pg_show_this_year_only: 'Onyesha {year} pekee',
    // ── Member SMS (BSS-KKKT-2026-041) ───────────────────────────────────
    sms_button:        'SMS',
    sms_title:         'Tuma ujumbe kuhusu ahadi hizi',
    sms_template:      'Ujumbe',
    sms_message:       'Kitakachotumwa',
    sms_will_go_to:    'Kitakwenda kwa',
    sms_unreachable:   'Hakuna namba sahihi ya simu, hivyo hakuna kinachoweza kutumwa.',
    sms_last_sent:     'Tayari kimetumwa',
    sms_failed_short:  'hakikufika',
    sms_characters:    'herufi',
    sms_part_one:      'SMS',
    sms_part_many:     'SMS',
    sms_left_in_part:  'zimebaki hapa',
    sms_edited:        'kimehaririwa',
    sms_non_gsm:       'Gharama imeongezeka kwa sababu ya',
    sms_non_gsm_hint:  'herufi moja nje ya alfabeti ya GSM hupunguza kikomo kutoka 160 hadi 70 kwa kila sehemu.',
    sms_too_long:      'Ni kirefu mno. Kikomo ni sehemu',
    sms_send:          'Tuma',
    sms_sending:       'Inatuma...',
    sms_sent:          'Ujumbe umetumwa.',
    sms_err_load:      'Imeshindikana kuandaa ujumbe.',
    sms_err_send:      'Ujumbe haukutumwa.',
    pg_no_access_title: 'Huna ruhusa ya sehemu hii',
    pg_no_access_body:  'Wadhifa wako haujumuishi sadaka na ahadi.',
  },
};

/**
 * useTranslation
 * ──────────────
 * Ref: BSS-KKKT-2026-021
 *
 * ⚠ MEMOISED, AND IT HAS TO STAY THAT WAY.
 *
 * This used to build a new object with a new `t` on every call:
 *
 *     const t = (key) => ...;
 *     return { t };
 *
 * Any component listing t in a dependency array therefore got a new identity
 * on every render. On app/dashboard/pledges/page.jsx that produced an endless
 * loop — loadAll depended on t, the effect depended on loadAll, loadAll called
 * setLoading(true), and round it went. Measured at 124 requests in 500ms
 * against the parish server, with the page flickering between its skeleton and
 * its content for as long as the tab stayed open.
 *
 * useMemo on [lang] makes both the object and the function stable, so
 * depending on t is safe. Note it must be the OBJECT that is memoised:
 * `{ t: useCallback(...) }` still hands back a fresh object each render and
 * breaks any caller that keeps the whole thing.
 */
export const useTranslation = (lang = 'en') => {
  return useMemo(() => {
    /**
     * @param {string} key
     * @param {Object} [vars] values for {placeholders} in the string, e.g.
     *                        t('pg_no_year_campaigns', { year: 2026 })
     *
     * Interpolation is opt-in: with no second argument the string is returned
     * exactly as before, so every existing call is unaffected. A placeholder
     * with no matching key is left visible rather than blanked, so a missing
     * value shows up in testing instead of reading as finished copy.
     *
     * vars is an argument, not a closure, so t stays memoised on lang alone —
     * see the warning above, which still applies.
     */
    const t = (key, vars) => {
      const raw = translations[lang]?.[key] ?? translations.en?.[key] ?? key;
      if (!vars) return raw;
      return String(raw).replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
    };
    return { t };
  }, [lang]);
};