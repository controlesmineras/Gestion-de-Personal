'use client';
import {useRef,useState,type FormEvent} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';

type Props = {
  titles: string[];
  onClose: () => void;
  onChange: (action: 'add' | 'remove', name: string) => Promise<void>;
};

export function JobTitleDialog({titles,onClose,onChange}: Props) {
  const [name,setName] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const submitting = useRef(false);

  async function change(action: 'add' | 'remove', title: string) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onChange(action,title);
      if (action === 'add') setName('');
      setNotice(action === 'add' ? 'Cargo agregado.' : 'Cargo retirado.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar el catálogo.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim()) void change('add',name.trim());
  }

  function remove(title: string) {
    if (window.confirm(`¿Quitar «${title}» de las opciones para nuevas asignaciones? Los funcionarios que ya lo tienen conservarán ese cargo.`)) {
      void change('remove',title);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="record-dialog">
      <DialogTitle>Administrar cargos</DialogTitle>
      <DialogDescription>Cargos disponibles al registrar o editar un funcionario.</DialogDescription>
      <form className="record-form" onSubmit={add}>
        <label className="wide">Nuevo cargo
          <input required maxLength={80} disabled={busy} value={name} autoComplete="off"
            onChange={event=>setName(event.target.value)} />
        </label>
        <div className="form-actions wide"><button className="primary" type="submit" disabled={busy || !name.trim()}>Agregar cargo</button></div>
      </form>
      {error && <p className="notice" role="alert">{error}</p>}
      {notice && <p className="record-note" role="status">{notice}</p>}
      {titles.length ? <div className="table-wrap">
        <table className="gp-table">
          <thead><tr><th scope="col">Cargo</th><th scope="col">Acción</th></tr></thead>
          <tbody>{titles.map(title=><tr key={title}>
            <td>{title}</td><td><button type="button" className="secondary" aria-label={'Quitar '+title}
              disabled={busy} onClick={()=>remove(title)}>Quitar</button></td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="record-note">No hay cargos disponibles.</p>}
    </DialogContent>
  </Dialog>;
}
