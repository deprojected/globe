import { useEffect, useRef, useState } from "react";
import { NUMBER_INPUT_STYLE } from "./panelStyles";

export interface INumberFieldProps {
    value: number;
    min?: number;
    max?: number;
    step: number;
    disabled?: boolean;
    title?: string;
    onChange: (value: number) => void;
}

/**
 * number input that keeps what is typed (i.e. an empty field or a lone "-") and applies every valid number, clamped to min and max
 * on leaving the field it shows the applied value again
 */
export function NumberField(props: INumberFieldProps) {

    const { value, min = -Infinity, max = Infinity, step, disabled, title, onChange } = props;

    const [input, setInput] = useState<string>(String(value));
    const focusedRef = useRef<boolean>(false);
    useEffect(() => {
        if (!focusedRef.current) {
            setInput(String(value));
        }
    }, [value]);

    return (
        <input
            type="number"
            style={NUMBER_INPUT_STYLE}
            min={min}
            max={max}
            step={step}
            value={input}
            disabled={disabled}
            title={title}
            onFocus={() => focusedRef.current = true}
            onChange={e => {
                setInput(e.target.value);
                const parsed = parseFloat(e.target.value);
                if (Number.isFinite(parsed)) {
                    onChange(Math.max(min, Math.min(max, parsed)));
                }
            }}
            onBlur={() => {
                focusedRef.current = false;
                setInput(String(value));
            }}
            onKeyDown={e => {
                if (e.key === 'Enter') {
                    e.currentTarget.blur();
                }
            }}
        />
    );

}
