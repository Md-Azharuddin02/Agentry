import { Menu } from 'lucide-react';
import { useState } from 'react';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import AccountBar from './AccountBar';
import { NavLinks } from './AppSidebar';

/** Replaces the sidebar below 1024px. */
export default function AppHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="app-header">
      <Button variant="ghost" icon={Menu} aria-label="Open menu" onClick={() => setOpen(true)} />
      <span className="brand">Agentry</span>
      {open && (
        <Modal title="Agentry" placement="left" onClose={() => setOpen(false)}>
          <NavLinks onNavigate={() => setOpen(false)} />
          <AccountBar />
        </Modal>
      )}
    </header>
  );
}
