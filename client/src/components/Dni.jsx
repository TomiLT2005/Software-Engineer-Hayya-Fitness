import { formatDni, onlyDigits } from '../utils/format';

/**
 * Muestra un DNI con puntos separadores visuales (ej. 40.123.456) mediante pseudo-elementos CSS,
 * de modo que al hacer doble clic o copiar (Ctrl+C / clic derecho → Copiar) se copien únicamente
 * los dígitos limpios sin puntos ("40123456").
 */
export default function Dni({ value, className = '' }) {
  const clean = onlyDigits(value);
  if (!clean) return <span className={className}>—</span>;

  const groups = formatDni(clean).split('.');

  const handleCopy = (e) => {
    const selection = window.getSelection?.()?.toString() || '';
    const stripped = selection ? selection.replace(/\./g, '').trim() : clean;
    if (stripped && e.clipboardData) {
      e.clipboardData.setData('text/plain', stripped);
      e.preventDefault();
    }
  };

  return (
    <span onCopy={handleCopy} className={className}>
      {groups.map((group, idx) => (
        <span key={idx} className={idx > 0 ? "before:content-['.']" : undefined}>
          {group}
        </span>
      ))}
    </span>
  );
}
