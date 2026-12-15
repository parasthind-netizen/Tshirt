'use client';

/** Uploads as soon as a file is chosen, then clears so the same file can be picked again. */
export function FileInput({ onFile, ...props }: { onFile: (form: FormData) => Promise<unknown>; accept: string; id?: string; disabled?: boolean; 'aria-label'?: string; 'aria-describedby'?: string }) {
  return (
    <input
      {...props} type="file"
      className="input !py-1.5 file:mr-4 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1.5 file:font-semibold file:text-bg"
      onChange={async (e) => {
        const input = e.currentTarget;
        const file = input.files?.[0];
        if (!file) return;
        const form = new FormData();
        form.set('file', file);
        await onFile(form);
        input.value = '';
      }}
    />
  );
}
