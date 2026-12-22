import * as React from "react";

import { cn } from "@/lib/utils";

const fieldBase =
  "w-full rounded-[10px] border border-line-strong bg-surface px-3 text-sm text-ink shadow-sm placeholder:text-muted/80 " +
  "transition-colors hover:border-ink-2/40 focus:border-primary focus:outline-none focus:ring-3 focus:ring-primary/15 " +
  "disabled:cursor-not-allowed disabled:bg-sunken aria-[invalid=true]:border-danger";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(fieldBase, "h-9", className)} {...props} />,
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(fieldBase, "min-h-24 py-2 leading-6", className)} {...props} />,
);
Textarea.displayName = "Textarea";

export const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        fieldBase,
        "h-9 cursor-pointer appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9",
        "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236b7587' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")]",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  ),
);
NativeSelect.displayName = "NativeSelect";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-[15px] font-medium text-ink-2", className)} {...props} />;
}

/** Label + control + hint/error, wired for screen readers. */
export function Field({
  label, htmlFor, hint, error, children, className, required,
}: {
  label: React.ReactNode; htmlFor: string; hint?: React.ReactNode; error?: string; children: React.ReactElement;
  className?: string; required?: boolean;
}) {
  const describedBy = error ? `${htmlFor}-error` : hint ? `${htmlFor}-hint` : undefined;
  const control = React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
    id: htmlFor,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  });
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required && <span className="ml-0.5 text-danger" aria-hidden>*</span>}
      </Label>
      {control}
      {error ? (
        <p id={`${htmlFor}-error`} className="text-[14.5px] text-danger" role="alert">{error}</p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-[14.5px] leading-5 text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
