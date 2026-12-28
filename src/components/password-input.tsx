"use client";

import { useRef, useState, type InputHTMLAttributes } from "react";

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function PasswordInput({
  className = "",
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="relative mt-2">
      <input
        {...props}
        className={`${className} pr-12`}
        ref={inputRef}
        style={{ ...props.style, paddingRight: "3rem" }}
        type={visible ? "text" : "password"}
      />
      <button
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="absolute right-1.5 top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition hover:bg-surface-raised hover:text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
        onClick={() => {
          const input = inputRef.current;
          const start = input?.selectionStart;
          const end = input?.selectionEnd;
          setVisible((current) => !current);
          requestAnimationFrame(() => {
            const updatedInput = inputRef.current;
            if (!updatedInput) return;
            updatedInput.focus();
            if (start !== null && start !== undefined && end !== null && end !== undefined) {
              updatedInput.setSelectionRange(start, end);
            }
          });
        }}
        onMouseDown={(event) => event.preventDefault()}
        type="button"
      >
        {visible ? (
          <svg
            aria-hidden="true"
            className="size-5"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.7"
            />
            <path
              d="M9.9 5.2A10.8 10.8 0 0112 5c5.2 0 8.7 4.3 9.5 6-.3.7-1.2 2-2.6 3.3M6.2 6.2C3.9 7.6 2.7 9.7 2.5 11c.8 1.7 4.3 6 9.5 6 1.1 0 2.1-.2 3-.5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.7"
            />
          </svg>
        ) : (
          <svg
            aria-hidden="true"
            className="size-5"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.7"
            />
            <circle
              cx="12"
              cy="12"
              r="2.7"
              stroke="currentColor"
              strokeWidth="1.7"
            />
          </svg>
        )}
      </button>
    </div>
  );
}
