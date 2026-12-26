import { useState } from 'react'
import { commentWidth, setCommentWidth, START_WIDTH } from '../../components/InlineWidth'
import { resetTextSizes, setTextSize, TEXT_SIZE_MAX, TEXT_SIZE_MIN, TEXT_SIZE_STEP, TEXT_SIZES, useSettings } from '../../lib/settings'
import { Btn, Group, Label, Row } from '../ui/kit'
import { More } from './More'

interface StepperProps {
  name: string
  value: number
  text: string
  min: number
  max: number
  step: number
  start: number
  onChange: (value: number) => void
}

const Stepper = ({ name, value, text, min, max, step, start, onChange }: StepperProps) => (
  <>
    {value !== start && (
      <Btn look="ghost" onClick={() => onChange(start)} aria-label={`Reset ${name}`}>
        Reset
      </Btn>
    )}
    <Btn data-repeat disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} aria-label={`Smaller: ${name}`}>
      −
    </Btn>
    <span className="sf-value">{text}</span>
    <Btn data-repeat disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} aria-label={`Bigger: ${name}`}>
      +
    </Btn>
  </>
)

const MAX_WIDTH = 2000

export const Device = () => {
  const { settings } = useSettings()
  const [width, setWidth] = useState(commentWidth)
  const sizeRow = ({ id, title, text }: (typeof TEXT_SIZES)[number]) => (
    <Row
      key={id}
      title={title}
      detail={text}
      actions={<Stepper name={title} value={settings.textSizes[id]} text={`${settings.textSizes[id]}%`} min={TEXT_SIZE_MIN} max={TEXT_SIZE_MAX} step={TEXT_SIZE_STEP} start={100} onChange={(size) => setTextSize(id, size)} />}
    />
  )
  const [first, ...others] = TEXT_SIZES
  return (
    <>
      <div className="sf-line">
        <Label>Text size · only on this device</Label>
        <Btn look="ghost" aria-label="Reset all text sizes" disabled={TEXT_SIZES.every(({ id }) => settings.textSizes[id] === 100)} onClick={resetTextSizes}>
          Reset all
        </Btn>
      </div>
      <Group label="Text size">{sizeRow(first)}</Group>
      <More id="sizes" label="the size of each part">
        <Group label="The size of each part">
          {others.map(sizeRow)}
          <Row
            title="Comment width"
            detail="How wide comment and question boxes are in full screen. You can also drag their edge."
            actions={
              <Stepper
                name="Comment width"
                value={width}
                text={`${width} px`}
                min={START_WIDTH}
                max={MAX_WIDTH}
                step={40}
                start={START_WIDTH}
                onChange={(next) => {
                  setCommentWidth(next)
                  setWidth(next)
                }}
              />
            }
          />
        </Group>
      </More>
    </>
  )
}
