import type { PayoutDocKind, WriterPayoutIdentity, WriterPayoutIdentityInput } from '../api';

/** สถานะยืนยันตัวตนจำลอง (โหมด mock ไม่มีการอัปโหลดจริง) */
const state: {
  legal_name: string;
  birth_date: string | null;
  phone: string;
  address: string;
  id_card_paths: string[];
  bank_book_paths: string[];
  submitted_at: string | null;
} = {
  legal_name: '',
  birth_date: null,
  phone: '',
  address: '',
  id_card_paths: [],
  bank_book_paths: [],
  submitted_at: null,
};

function snapshot(): WriterPayoutIdentity {
  return {
    complete: Boolean(
      state.legal_name && state.birth_date && state.phone && state.address
      && state.id_card_paths.length > 0 && state.bank_book_paths.length > 0,
    ),
    legal_name: state.legal_name,
    birth_date: state.birth_date,
    phone: state.phone,
    address: state.address,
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

export function mockSavePayoutIdentity(input: WriterPayoutIdentityInput): WriterPayoutIdentity {
  state.legal_name = input.legal_name.trim();
  state.birth_date = input.birth_date;
  state.phone = input.phone.replace(/\D/g, '');
  state.address = input.address.trim();
  state.id_card_paths = input.id_card_paths ?? state.id_card_paths;
  state.bank_book_paths = input.bank_book_paths ?? state.bank_book_paths;
  state.submitted_at = new Date().toISOString();
  return snapshot();
}
