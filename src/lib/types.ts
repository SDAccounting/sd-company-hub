// Role tiers mirror Double's existing permission model (superAdmin /
// practiceAdmin / manager / practiceEmployee) collapsed to three tiers,
// since the Hub doesn't need to distinguish superAdmin vs practiceAdmin yet.
export type StaffRole = "admin" | "manager" | "staff";

export type ClientStatus = "lead" | "active" | "inactive" | "archived";

export interface Staff {
  id: string;
  auth_user_id: string | null; // null for past employees (no login)
  full_name: string;
  email: string;
  role: StaffRole;
  active: boolean;
}

export interface ModuleAccessGrant {
  staff_id: string;
  module_key: string;
  granted_at: string;
  granted_by: string | null;
}

export interface Client {
  id: string;
  legal_name: string;
  display_name: string;
  status: ClientStatus;
  entity_type: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  cra_business_number: string | null;
  hst_number: string | null;
  payroll_account_number: string | null;
  wsib_number: string | null;
  eht_number: string | null;
  year_end: string | null; // stored as MM-DD
  accounting_software: string | null;
  qbo_realm_id: string | null;
  review_profile?: string | null;
  auto_month_end?: boolean | null;
  accountant_firm: string | null;
  accountant_name: string | null;
  accountant_phone: string | null;
  accountant_email: string | null;
  preparer_name: string | null;
  reviewer_name: string | null;
  preparer_staff_id: string | null;
  reviewer_staff_id: string | null;
  service_level: "monthly" | "year_end_only";
  in_close_tracker: boolean;
  reporting_frequency: string | null;
  primary_staff_id: string | null;
  close_checklist_template_id: string | null;
  runs_payroll: boolean;
  payroll_frequency: string | null;
  payroll_platform: string | null;
  sop_url: string | null;
  claude_folder_url?: string | null;
  sop_content: string | null;
  remit_owner_staff_id: string | null;
  remit_contact_first: string | null;
  remit_notes: string | null;
  month_end_freq: "none" | "monthly" | "quarterly" | "annual";
  month_end_anchor: number;
  month_end_annual_month: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type TaxType =
  | "hst"
  | "hst_instalment"
  | "wsib"
  | "eht"
  | "payroll_remittance"
  | "corporate_instalment"
  | "qpp"
  | "etd_b"
  | "etd_10"
  | "pst"
  | "year_end"
  | "t4"
  | "t4a"
  | "t5"
  | "t5018"
  | "other";

export interface ClientTaxAccount {
  id: string;
  client_id: string;
  tax_type: TaxType;
  account_number: string | null;
  frequency: string | null;
  filing_months: string[] | null;
  we_pay: boolean;
  we_file: boolean;
  notes: string | null;
  created_at: string;
}

export type AccountKind = "bank" | "credit_card" | "loc" | "loan";

export interface ClientFinancialAccount {
  id: string;
  client_id: string;
  kind: AccountKind;
  name: string;
  institution: string | null;
  last4: string | null;
  active: boolean;
  sort_order: number;
  notes: string | null;
  statement_source: "bank_feed" | "we_fetch" | "client_sends" | "platform" | "other";
  statement_day: number | null;
  categorize_day: number | null;
  close_day: number | null;
  provided_by_staff_id: string | null;
  how_to: string | null;
  claude_skill: string | null;
  source_url: string | null;
  created_at: string;
}

export type TaskStatus = "open" | "done";

export interface Task {
  id: string;
  client_id: string | null;
  title: string;
  status: TaskStatus;
  assigned_staff_id: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

export type CloseStatus = "not_started" | "in_progress" | "done";

export interface ClientClose {
  id: string;
  client_id: string;
  month_date: string; // always the 1st of the month
  status: CloseStatus;
  preparer_staff_id: string | null;
  reviewer_staff_id: string | null;
  due_date: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface CloseChecklistItem {
  id: string;
  close_id: string;
  phase: string;
  title: string;
  sort_order: number;
  is_done: boolean;
  role: "preparer" | "reviewer";
  due_date: string | null;
  assignee_staff_id: string | null;
  how_to: string | null;
  claude_skill: string | null;
  checklist: { text: string; done: boolean }[] | null;
  source_extra_id: string | null;
  source_template_item_id: string | null;
  done_by: string | null;
  done_at: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CloseChecklistTemplate {
  id: string;
  name: string;
  is_default: boolean;
  active: boolean;
  created_at: string;
}

export interface CloseChecklistTemplateItem {
  id: string;
  template_id: string;
  phase: string;
  title: string;
  sort_order: number;
}

export type EngagementStatus = "not_started" | "in_progress" | "waiting_on_client" | "on_hold" | "complete";

export type CleanupAccountKind =
  | "bank"
  | "credit_card"
  | "loan"
  | "line_of_credit"
  | "hst"
  | "payroll"
  | "wsib"
  | "corporate_tax";

export interface CleanupEngagement {
  id: string;
  client_id: string;
  period_label: string;
  scope_label: string;
  period_start: string | null;
  period_end: string | null;
  sort_order: number;
  assigned_staff_id: string | null;
  status: EngagementStatus;
  work_started_on: string | null;
  work_completed_on: string | null;
  notes: string | null;
  ignition_proposal_slug: string | null;
  ignition_proposal_ref: string | null;
}

export interface CleanupAccount {
  id: string;
  engagement_id: string;
  kind: CleanupAccountKind;
  name: string;
  sort_order: number;
}

export interface CleanupChecklistItem {
  id: string;
  engagement_id: string;
  account_id: string | null;
  phase: string;
  title: string;
  sort_order: number;
  admin_only: boolean;
  is_done: boolean;
  is_blocked: boolean;
  done_at: string | null;
  done_by: string | null;
  note: string | null;
}

export interface TimesheetCategory {
  id: string;
  name: string;
  active: boolean;
  created_at: string;
}

export interface TimesheetLock {
  id: string;
  period_start: string;
  period_end: string;
  note: string | null;
  locked_by: string | null;
  locked_at: string;
}

export interface TimeEntry {
  id: string;
  staff_id: string;
  client_id: string | null;
  category_id: string | null;
  engagement_id: string | null;
  entry_date: string;
  hours: number;
  note: string | null;
  is_sample: boolean;
  created_at: string;
  updated_at: string;
}
