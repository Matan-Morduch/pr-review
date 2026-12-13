import { useState } from 'react'
import { commentWidth, setCommentWidth, START_WIDTH } from '../../components/InlineWidth'
import { resetTextSizes, setTextSize, TEXT_SIZE_MAX, TEXT_SIZE_MIN, TEXT_SIZE_STEP, TEXT_SIZES, useSettings } from '../../lib/settings'
import { Btn, Group, Label, Row } from '../ui/kit'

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
  return (
    <>
      <div className="sf-line">
        <Label>Text sizes · only on this device</Label>
        <Btn look="ghost" disabled={TEXT_SIZES.every(({ id }) => settings.textSizes[id] === 100)} onClick={resetTextSizes}>
          Reset all
        </Btn>
      </div>
      <Group label="Text sizes">
        {TEXT_SIZES.map(({ id, title, text }) => (
          <Row
            key={id}
            title={title}
            detail={text}
            actions={<Stepper name={title} value={settings.textSizes[id]} text={`${settings.textSizes[id]}%`} min={TEXT_SIZE_MIN} max={TEXT_SIZE_MAX} step={TEXT_SIZE_STEP} start={100} onChange={(size) => setTextSize(id, size)} />}
          />
        ))}
      </Group>
      <Label>Comments on the code · only on this device</Label>
      <Group label="Comments on the code">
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
    </>
  )
}
