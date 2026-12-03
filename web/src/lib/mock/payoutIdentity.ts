import type { PayoutDocKind, WriterPayoutIdentity, WriterPayoutIdentityInput } from '../api';

/** สถานะยืนยันตัวตนจำลอง (โหมด mock ไม่มีการอัปโหลดจริง) */
const state: {
  legal_name: string;
  birth_date: string | null;
  phone: string;
  address: string;
  id_card_path: string | null;
  bank_book_path: string | null;
  signed_copy_path: string | null;
  submitted_at: string | null;
} = {
  legal_name: '',
  birth_date: null,
  phone: '',
  address: '',
  id_card_path: null,
  bank_book_path: null,
  signed_copy_path: null,
  submitted_at: null,
};

function snapshot(): WriterPayoutIdentity {
  return {
    complete: Boolean(
      state.legal_name && state.birth_date && state.phone && state.address
      && state.id_card_path && state.bank_book_path && state.signed_copy_path,
    ),
    legal_name: state.legal_name,
    birth_date: state.birth_date,
    phone: state.phone,
    address: state.address,
    has_id_card: Boolean(state.id_card_path),
    has_bank_book: Boolean(state.bank_book_path),
    has_signed_copy: Boolean(state.signed_copy_path),
    submitted_at: state.submitted_at,
  };
}

export function mockPayoutIdentity(): WriterPayoutIdentity {
  return snapshot();
}

export function mockUploadPayoutDocument(kind: PayoutDocKind): string {
  return `mock/${kind}-${Date.now()}.jpg`;
}

export function mockSavePayoutIdentity(input: WriterPayoutIdentityInput): WriterPayoutIdentity {
  state.legal_name = input.legal_name.trim();
  state.birth_date = input.birth_date;
  state.phone = input.phone.replace(/\D/g, '');
  state.address = input.address.trim();
  state.id_card_path = input.id_card_path ?? state.id_card_path;
  state.bank_book_path = input.bank_book_path ?? state.bank_book_path;
  state.signed_copy_path = input.signed_copy_path ?? state.signed_copy_path;
  state.submitted_at = new Date().toISOString();
  return snapshot();
}
