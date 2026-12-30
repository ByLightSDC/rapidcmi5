import { AlignLeft, AlignCenter, AlignRight } from 'lucide-react';
import { ToolButton } from '../../../inputs/buttons/ToolButton';

export interface AlignmentToolbarControlsProps {
  currentAlignment: string;
  onAlignmentChange: (value: 'left' | 'center' | 'right') => void;
  disabled?: boolean;
}

export const alignmentOptions = [
  { value: 'left', label: 'Align Left', Icon: AlignLeft },
  { value: 'center', label: 'Align Center', Icon: AlignCenter },
  { value: 'right', label: 'Align Right', Icon: AlignRight },
] as const;

export function AlignmentToolbarControls({
  currentAlignment,
  onAlignmentChange,
  disabled,
}: AlignmentToolbarControlsProps) {
  return (
    <>
      {alignmentOptions.map(({ value, label, Icon }) => (
        <ToolButton
          compact
          key={value}
          label={label}
          Icon={Icon}
          pressed={currentAlignment === value}
          disabled={disabled}
          onClick={() => onAlignmentChange(value)}
        />
      ))}
    </>
  );
}
