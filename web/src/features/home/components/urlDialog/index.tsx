import { materialUrlProblem } from '@shared/rules.ts';
import { useState } from 'react';
import { Dialog } from '@/shared/components/dialog/index.tsx';
import { useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 附網址的對話框；網址的格式對了才交出去。 */
export function UrlDialog({ onAttach, onClose }: { onAttach(url: string): void; onClose(): void }) {
  const { home: t, materials } = useText();
  const [url, setUrl] = useState('');
  const [wrong, setWrong] = useState(false);
  const submit = () => (materialUrlProblem(url) ? setWrong(true) : onAttach(url.trim()));
  return (
    <Dialog title={t.attachUrl} onClose={onClose}>
      <form className={styles.form} noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input
          type="url"
          aria-label={t.url}
          placeholder="https://"
          autoFocus
          aria-invalid={wrong}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setWrong(false);
          }}
        />
        <button type="submit" className="main">{t.attach}</button>
      </form>
      {wrong && <p role="alert">{materials.bad_url}</p>}
    </Dialog>
  );
}
