import type {
  AdminAuthorIdentity,
  AdminPayoutIdentityRow,
  PayoutDocKind,
  PayoutIdentityStatus,
  WriterPayoutIdentity,
  WriterPayoutSettingsInput,
} from '../api';

/** สถานะยืนยันตัวตนจำลอง (โหมด mock ไม่มีการอัปโหลดจริง) */
const state: {
  status: PayoutIdentityStatus;
  review_note: string | null;
  legal_name: string;
  birth_date: string | null;
  phone: string;
  address: string;
  address_line: string;
  province: string;
  district: string;
  subdistrict: string;
  postcode: string;
  id_card_paths: string[];
  bank_book_paths: string[];
  submitted_at: string | null;
  reviewed_at: string | null;
} = {
  status: 'none',
  review_note: null,
  legal_name: '',
  birth_date: null,
  phone: '',
  address: '',
  address_line: '',
  province: '',
  district: '',
  subdistrict: '',
  postcode: '',
  id_card_paths: [],
  bank_book_paths: [],
  submitted_at: null,
  reviewed_at: null,
};

function isComplete(): boolean {
  return Boolean(
    state.legal_name && state.birth_date && state.phone && state.address
    && state.id_card_paths.length > 0 && state.bank_book_paths.length > 0,
  );
}

function snapshot(): WriterPayoutIdentity {
  return {
    complete: isComplete(),
    status: state.status,
    review_note: state.status === 'rejected' ? state.review_note : null,
    legal_name: state.legal_name,
    birth_date: state.birth_date,
    phone: state.phone,
    address: state.address,
    address_line: state.address_line,
    province: state.province,
    district: state.district,
    subdistrict: state.subdistrict,
    postcode: state.postcode,
    has_id_card: state.id_card_paths.length > 0,
    has_bank_book: state.bank_book_paths.length > 0,
    id_card_count: state.id_card_paths.length,
    bank_book_count: state.bank_book_paths.length,
    submitted_at: state.submitted_at,
  };
}

export function mockPayoutIdentity(): WriterPayoutIdentity {
  return snapshot();
}

export function mockUploadPayoutDocument(kind: PayoutDocKind): string {
  return `mock/${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
}

/** บันทึกข้อมูลยืนยันตัวตน → เข้าคิว pending (ยกเว้นไม่มีการแก้ไขหลังอนุมัติแล้ว) */
export function mockSavePayoutIdentity(input: WriterPayoutSettingsInput): WriterPayoutIdentity {
  const nextPhone = input.phone.replace(/\D/g, '');
  const nextAddress = [input.address_line.trim(), input.subdistrict, input.district, input.province, input.postcode]
    .join(' ');
  const nextIdCard = input.id_card_paths ?? state.id_card_paths;
  const nextBankBook = input.bank_book_paths ?? state.bank_book_paths;
  const unchanged = state.legal_name === input.legal_name.trim()
    && state.birth_date === input.birth_date
    && state.phone === nextPhone
    && state.address === nextAddress
    && state.id_card_paths === nextIdCard
    && state.bank_book_paths === nextBankBook;

  state.legal_name = input.legal_name.trim();
  state.birth_date = input.birth_date;
  state.phone = nextPhone;
  state.address = nextAddress;
  state.address_line = input.address_line.trim();
  state.province = input.province;
  state.district = input.district;
  state.subdistrict = input.subdistrict;
  state.postcode = input.postcode;
  state.id_card_paths = nextIdCard;
  state.bank_book_paths = nextBankBook;
  if (!(unchanged && state.status === 'approved')) {
    state.status = 'pending';
    state.review_note = null;
    state.reviewed_at = null;
    state.submitted_at = new Date().toISOString();
  }
  return snapshot();
}

export function mockAdminAuthorIdentity(): AdminAuthorIdentity {
  if (state.status === 'none') return { found: false };
  return {
    found: true,
    status: state.status,
    legal_name: state.legal_name,
    birth_date: state.birth_date,
    phone: state.phone,
    address: state.address,
    id_card_paths: state.id_card_paths,
    bank_book_paths: state.bank_book_paths,
    submitted_at: state.submitted_at,
    reviewed_at: state.reviewed_at,
    review_note: state.review_note,
    complete: isComplete(),
  };
}

export function mockAdminListPayoutIdentities(
  authorId: string,
  status: PayoutIdentityStatus | 'all',
): AdminPayoutIdentityRow[] {
  if (state.status === 'none') return [];
  if (status !== 'all' && state.status !== status) return [];
  return [{
    author_id: authorId,
    display_name: state.legal_name,
    legal_name: state.legal_name,
    status: state.status,
    submitted_at: state.submitted_at,
  }];
}

export function mockReviewPayoutIdentity(decision: 'approved' | 'rejected', note?: string): void {
  state.status = decision;
  state.review_note = note?.trim() || null;
  state.reviewed_at = new Date().toISOString();
}
