import type { FieldEdit } from '../../view/edit-commands';
import { EditableCell } from '../right/EditableCell';
import { FormField } from '../right/EntityForm';

/** A field of an item, committed like the forms' of the right panel. */
export function ItemField({
  field,
  label,
  value,
  toEdit,
  area = false,
  placeholder,
}: {
  field: string;
  label: string;
  value: string;
  toEdit: (text: string) => FieldEdit;
  area?: boolean;
  placeholder?: string;
}) {
  return (
    <FormField label={label}>
      {(id) => (
        <EditableCell
          id={id}
          kind={area ? 'text' : 'field'}
          testId={`dictionary-field-${field}`}
          errorTestId={`dictionary-field-${field}-error`}
          label={label}
          value={value}
          placeholder={placeholder}
          toEdit={toEdit}
        />
      )}
    </FormField>
  );
}
