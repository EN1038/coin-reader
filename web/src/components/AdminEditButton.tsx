import { IconPencil } from './icons';

/** Shared admin table “edit” control — pencil icon with primary color. */
export function AdminEditButton({
  onClick,
  disabled,
  'aria-label': ariaLabel = 'แก้ไข',
  title,
}: {
  onClick: () => void;
  disabled?: boolean;
  'aria-label'?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm admin-btn-edit"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
    >
      <IconPencil size={16} />
    </button>
  );
}
