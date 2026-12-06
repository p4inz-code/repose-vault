// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Atharva Patil, P4inz Interactive Labs.

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Eye, EyeOff, Search, Copy, Check, Trash2, Star,
  X, Edit3, Undo, Download, Upload
} from 'lucide-react';
import type { VaultItem, ItemCategory, VaultField, OSPlatform } from './types';
import type { ThemeMode } from './lockTypes';
import { COLLECTIONS, INITIAL_ITEMS } from './mockData';
import { generateMockTotp } from './utils';
import {
  getOrCreateSalt,
  deriveKeyFromPassword,
  saveVaultItems,
  loadVaultItems,
  wipeVaultDatabase
} from './cryptoEngine';
import { LockScreen } from './LockScreen';
import { OSTitlebar } from './OSTitlebar';
import { InstallerWizard } from './InstallerWizard';
import { ReposeLogo } from './ReposeLogo';
import { CustomSelect, CustomToggle } from './CustomControls';

const isTauriRuntime = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    return (localStorage.getItem('repose_theme') as ThemeMode) || 'dark';
  });

  const os: OSPlatform = useMemo(() => {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('mac')) return 'macos';
    if (ua.includes('linux')) return 'linux';
    return 'windows';
  }, []);

  // Session state
  const [isLocked, setIsLocked] = useState<boolean>(true);
  const [needsSetup, setNeedsSetup] = useState<boolean>(() => {
    if (!isTauriRuntime() && typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('preview') === 'setup';
    }
    return false;
  });
  const [activeKey, setActiveKey] = useState<CryptoKey | null>(null);
  const [appModeInfo, setAppModeInfo] = useState<{
    mode: 'vault' | 'installer' | 'uninstall';
    defaultInstallDir: string;
    alreadyInstalled: boolean;
  }>(() => {
    if (!isTauriRuntime() && typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('preview');
      if (p === 'installer' || p === 'uninstall') {
        return {
          mode: p,
          defaultInstallDir: 'C:\\Users\\Admin\\AppData\\Local\\Programs\\Repose',
          alreadyInstalled: false,
        };
      }
    }
    return { mode: 'vault', defaultInstallDir: '', alreadyInstalled: false };
  });
  const [updateProgress, setUpdateProgress] = useState<{
    stage: string;
    percent: number;
    detail: string;
  } | null>(null);

  // Vault Items & Navigation (Zero demo data in native desktop release)
  const [items, setItems] = useState<VaultItem[]>(() => (isTauriRuntime() ? [] : INITIAL_ITEMS));
  const [selectedItemId, setSelectedItemId] = useState<string>(() => (isTauriRuntime() ? '' : INITIAL_ITEMS[0].id));
  const [selectedCollection, setSelectedCollection] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'vault' | 'settings' | 'about'>('vault');

  // Clipboard & UI Feedback
  const [clipboardToast, setClipboardToast] = useState<{ message: string; countdown: number } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Dialogs & Reveal states
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [isCommandOpen, setIsCommandOpen] = useState<boolean>(false);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [confirmShred, setConfirmShred] = useState<boolean>(false);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [uninstallRedirect, setUninstallRedirect] = useState<boolean>(false);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});

  // Auto-Lock Timer & OS Compatibility Preferences
  const [idleSeconds, setIdleSeconds] = useState<number>(0);
  const idleSecondsRef = useRef<number>(0);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(5);
  const [clipboardClearSeconds, setClipboardClearSeconds] = useState<number>(() => {
    const saved = localStorage.getItem('repose_clip_clear');
    return saved !== null ? Number(saved) : 25;
  });
  const [closeToTray, setCloseToTray] = useState<boolean>(() => {
    return localStorage.getItem('repose_close_to_tray') === 'true';
  });
  const [reduceMotion, setReduceMotion] = useState<boolean>(() => {
    return localStorage.getItem('repose_reduce_motion') === 'true';
  });
  const [allowUpdateCheck, setAllowUpdateCheck] = useState<boolean>(() => {
    return localStorage.getItem('repose_allow_updates') === 'true';
  });
  const [updateStatus, setUpdateStatus] = useState<{
    checking: boolean;
    message: string;
    latestVersion?: string;
    updateAvailable?: boolean;
    setupUrl?: string;
    setupName?: string;
    sha256sumsUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenLock: (() => void) | undefined;
    let unlistenUpdate: (() => void) | undefined;
    (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const { listen } = await import('@tauri-apps/api/event');
        const info = await invoke<{
          mode: 'vault' | 'installer' | 'uninstall';
          defaultInstallDir: string;
          alreadyInstalled: boolean;
        }>('get_app_mode');
        setAppModeInfo(info);
        if (info.mode === 'vault') {
          const exists = await invoke<boolean>('check_vault_exists');
          setNeedsSetup(!exists);
        }
        unlistenLock = await listen('repose://force-lock', () => {
          setIsLocked(true);
          setActiveKey(null);
          setItems([]);
          setSelectedItemId('');
          setRevealedSecrets({});
          setIsModalOpen(false);
          setIsCommandOpen(false);
        });
        unlistenUpdate = await listen<{ stage: string; percent: number; detail: string }>(
          'repose://update-progress',
          ev => setUpdateProgress(ev.payload)
        );
        if (info.mode === 'vault' && localStorage.getItem('repose_allow_updates') === 'true') {
          invoke<{
            current_version: string;
            latest_version: string;
            update_available: boolean;
            setup_url?: string;
            setup_name?: string;
            sha256sums_url?: string;
          }>('check_for_updates')
            .then(res => {
              if (res.update_available) {
                setUpdateStatus({
                  checking: false,
                  latestVersion: res.latest_version,
                  updateAvailable: true,
                  setupUrl: res.setup_url,
                  setupName: res.setup_name,
                  sha256sumsUrl: res.sha256sums_url,
                  message: `Update available: ${res.latest_version}`,
                });
              }
            })
            .catch(() => {});
        }
      } catch {
        // Fallback to browser preview
      }
    })();
    return () => {
      if (unlistenLock) unlistenLock();
      if (unlistenUpdate) unlistenUpdate();
    };
  }, []);

  // Resizable 3-Pane Widths
  const [sidebarWidth, setSidebarWidth] = useState<number>(184);
  const [listWidth, setListWidth] = useState<number>(264);
  const draggingPane = useRef<'sidebar' | 'list' | null>(null);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingPane.current) return;
      if (draggingPane.current === 'sidebar') {
        setSidebarWidth(Math.min(240, Math.max(150, e.clientX)));
      } else if (draggingPane.current === 'list') {
        setListWidth(Math.min(360, Math.max(220, e.clientX - sidebarWidth)));
      }
    };
    const onMouseUp = () => {
      draggingPane.current = null;
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [sidebarWidth]);

  // Generic Field Item Form Model
  const [formCategory, setFormCategory] = useState<ItemCategory>('login');
  const [formTitle, setFormTitle] = useState<string>('');
  const [formCollection, setFormCollection] = useState<string>('access');
  const [formIdentifier, setFormIdentifier] = useState<string>('');
  const [formSecret, setFormSecret] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');
  const [formFields, setFormFields] = useState<VaultField[]>([]);

  const commandRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDark = theme === 'dark';

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('repose_theme', next);
  };

  const performLock = () => {
    if (isTauriRuntime()) {
      import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('lock_vault_ipc'))
        .catch(() => {});
      setItems([]);
      setSelectedItemId('');
    }
    setIsLocked(true);
    setActiveKey(null);
    setRevealedSecrets({});
    setIsModalOpen(false);
    setIsCommandOpen(false);
  };

  // Timer Tick (1s interval without re-subscribing every render)
  useEffect(() => {
    const timer = setInterval(() => {
      if (!isLocked) {
        idleSecondsRef.current += 1;
        if (autoLockMinutes > 0 && idleSecondsRef.current >= autoLockMinutes * 60) {
          idleSecondsRef.current = 0;
          setIdleSeconds(0);
          performLock();
        } else {
          setIdleSeconds(idleSecondsRef.current);
        }
      }

      setClipboardToast(prev => {
        if (!prev) return null;
        if (prev.countdown <= 1) {
          navigator.clipboard.writeText('').catch(() => {});
          return null;
        }
        return { ...prev, countdown: prev.countdown - 1 };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isLocked, autoLockMinutes]);

  // Global Keyboard Shortcuts & Activity Reset
  useEffect(() => {
    const resetIdle = () => {
      idleSecondsRef.current = 0;
      setIdleSeconds(0);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      idleSecondsRef.current = 0;
      setIdleSeconds(0);
      if (isLocked) return;

      if (e.key === 'Escape') {
        if (isModalOpen) { setIsModalOpen(false); return; }
        if (isCommandOpen) { setIsCommandOpen(false); return; }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandQuery('');
        setIsCommandOpen(prev => !prev);
        setTimeout(() => commandRef.current?.focus(), 50);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setIsEditing(false);
        setFormCategory('login');
        setFormTitle('');
        setFormCollection(selectedCollection !== 'all' && selectedCollection !== 'favorites' && selectedCollection !== 'trash' ? selectedCollection : 'access');
        setFormIdentifier('');
        setFormSecret('');
        setFormNotes('');
        setFormFields([{ id: 'f1', label: 'Reference / Host', value: '', isSecret: false, fieldKind: 'text' }]);
        setIsModalOpen(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        performLock();
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', resetIdle);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', resetIdle);
    };
  }, [isLocked, isModalOpen, isCommandOpen, selectedCollection]);

  // First-time A -> B -> C Vault Creation
  const handleCompleteSetup = async (passphrase: string, quickPin?: string, recoveryKey?: string) => {
    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<{ itemsJson: string; initialized: boolean }>('unlock_vault', {
        credential: passphrase,
        initialItemsJson: '[]',
        quickPin: quickPin || null,
        recoveryKey: recoveryKey || null,
      });
      const loaded = JSON.parse(res.itemsJson) as VaultItem[];
      setItems(loaded);
      setNeedsSetup(false);
      setIsLocked(false);
      setIdleSeconds(0);
      return;
    }

    const salt = getOrCreateSalt();
    const derivedKey = await deriveKeyFromPassword(passphrase, salt);
    setActiveKey(derivedKey);
    await saveVaultItems(derivedKey, INITIAL_ITEMS);
    setItems(INITIAL_ITEMS);
    setSelectedItemId(INITIAL_ITEMS[0].id);
    setNeedsSetup(false);
    setIsLocked(false);
    setIdleSeconds(0);
  };

  // Authenticated through LockScreen
  const handleAuthenticated = async (credential: string, authMode?: string) => {
    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<{ itemsJson: string; initialized: boolean }>('unlock_vault', {
        credential,
        initialItemsJson: '[]',
        authMode: authMode || null,
      });
      const loaded = JSON.parse(res.itemsJson) as VaultItem[];
      setItems(loaded);
      const firstValid = loaded.find(i => !i.isTrash) || loaded[0];
      setSelectedItemId(firstValid ? firstValid.id : '');
      setIsLocked(false);
      setIdleSeconds(0);
      return;
    }

    try {
      const salt = getOrCreateSalt();
      const derivedKey = await deriveKeyFromPassword(credential, salt);
      setActiveKey(derivedKey);

      const loaded = await loadVaultItems(derivedKey).catch(() => null);
      if (loaded && loaded.length > 0) {
        setItems(loaded);
        const firstValid = loaded.find(i => !i.isTrash) || loaded[0];
        if (firstValid) setSelectedItemId(firstValid.id);
      } else {
        await saveVaultItems(derivedKey, INITIAL_ITEMS);
        setItems(INITIAL_ITEMS);
        setSelectedItemId(INITIAL_ITEMS[0].id);
      }

      setIsLocked(false);
      setIdleSeconds(0);
    } catch (e) {
      console.error('Decryption error:', e);
    }
  };

  const handleLock = async () => {
    if (isTauriRuntime()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('lock_vault_ipc');
      } catch {
        // Ensure UI locks regardless
      }
      setItems([]);
      setSelectedItemId('');
    }
    setIsLocked(true);
    setActiveKey(null);
    setRevealedSecrets({});
    setIsModalOpen(false);
    setIsCommandOpen(false);
  };

  const triggerCopy = (text: string, label: string, elemId?: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    if (elemId) {
      setCopiedId(elemId);
      setTimeout(() => setCopiedId(null), 1400);
    }
    if (clipboardClearSeconds > 0) {
      setClipboardToast({
        message: `${label} copied. Auto-clearing in`,
        countdown: clipboardClearSeconds
      });
    } else {
      setClipboardToast({
        message: `${label} copied.`,
        countdown: 3
      });
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter(item => {
      if (item.isTrash && selectedCollection !== 'trash') return false;
      if (!item.isTrash && selectedCollection === 'trash') return false;
      if (selectedCollection === 'favorites' && !item.favorite) return false;
      if (selectedCollection !== 'all' && selectedCollection !== 'favorites' && selectedCollection !== 'trash') {
        if (item.collectionId !== selectedCollection) return false;
      }
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        (item.primaryIdentifier && item.primaryIdentifier.toLowerCase().includes(q)) ||
        (item.notes && item.notes.toLowerCase().includes(q)) ||
        item.fields.some(f => f.value.toLowerCase().includes(q) || f.label.toLowerCase().includes(q))
      );
    });
  }, [items, selectedCollection, searchQuery]);

  const selectedItem = useMemo(() => {
    return filteredItems.find(i => i.id === selectedItemId) || filteredItems[0] || null;
  }, [filteredItems, selectedItemId]);

  const persistItems = async (newItems: VaultItem[]) => {
    setItems(newItems);
    if (isTauriRuntime()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('save_vault_items_ipc', { itemsJson: JSON.stringify(newItems) });
      } catch (e) {
        console.error('Failed to write encrypted REPOSE01 vault:', e);
        setClipboardToast({ message: `Save failed: ${String(e)}`, countdown: 4 });
      }
      return;
    }
    if (activeKey) {
      try {
        await saveVaultItems(activeKey, newItems);
      } catch (e) {
        console.error('Failed to write encrypted vault:', e);
      }
    }
  };

  const openCreateModal = () => {
    setIsEditing(false);
    setFormCategory('login');
    setFormTitle('');
    setFormCollection(selectedCollection !== 'all' && selectedCollection !== 'favorites' && selectedCollection !== 'trash' ? selectedCollection : 'access');
    setFormIdentifier('');
    setFormSecret('');
    setFormNotes('');
    setFormFields([
      { id: 'f1', label: 'Reference / Host', value: '', isSecret: false, fieldKind: 'text' }
    ]);
    setIsModalOpen(true);
  };

  const openEditModal = (item: VaultItem) => {
    setIsEditing(true);
    setFormCategory(item.category || 'login');
    setFormTitle(item.title);
    setFormCollection(item.collectionId);
    setFormIdentifier(item.primaryIdentifier || '');
    setFormSecret(item.primarySecret || '');
    setFormNotes(item.notes || '');
    setFormFields(Array.isArray(item.fields) ? [...item.fields] : []);
    setIsModalOpen(true);
  };

  const handleCategoryChange = (cat: ItemCategory) => {
    setFormCategory(cat);
    // Pre-populate sensible structured fields and default space by category
    if (cat === 'server') {
      setFormCollection('infrastructure');
      setFormFields([
        { id: `f-${Date.now()}-1`, label: 'Host Address', value: '', isSecret: false, fieldKind: 'text' },
        { id: `f-${Date.now()}-2`, label: 'Port', value: '22', isSecret: false, fieldKind: 'text' },
        { id: `f-${Date.now()}-3`, label: 'Passphrase', value: '', isSecret: true, fieldKind: 'secret' }
      ]);
    } else if (cat === 'database') {
      setFormCollection('infrastructure');
      setFormFields([
        { id: `f-${Date.now()}-1`, label: 'Host', value: '', isSecret: false, fieldKind: 'text' },
        { id: `f-${Date.now()}-2`, label: 'Port', value: '5432', isSecret: false, fieldKind: 'text' },
        { id: `f-${Date.now()}-3`, label: 'Database Name', value: '', isSecret: false, fieldKind: 'text' }
      ]);
    } else if (cat === 'card') {
      setFormCollection('finance');
      setFormFields([
        { id: `f-${Date.now()}-1`, label: 'Expiry Date', value: '', isSecret: false, fieldKind: 'text' },
        { id: `f-${Date.now()}-2`, label: 'CVV', value: '', isSecret: true, fieldKind: 'secret' },
        { id: `f-${Date.now()}-3`, label: 'PIN', value: '', isSecret: true, fieldKind: 'secret' }
      ]);
    } else if (cat === 'token') {
      setFormCollection('access');
      setFormFields([
        { id: `f-${Date.now()}-1`, label: 'Scope / Environment', value: 'Production', isSecret: false, fieldKind: 'text' },
        { id: `f-${Date.now()}-2`, label: 'API Endpoint', value: '', isSecret: false, fieldKind: 'url' }
      ]);
    } else if (cat === 'recovery') {
      setFormCollection('offline');
      setFormFields([
        { id: `f-${Date.now()}-1`, label: 'Format', value: 'BIP-39 (24 Words)', isSecret: false, fieldKind: 'text' },
        { id: `f-${Date.now()}-2`, label: 'Derivation Path', value: "m/44'/0'/0'/0", isSecret: false, fieldKind: 'text' }
      ]);
    } else {
      setFormCollection('access');
      setFormFields([
        { id: `f-${Date.now()}-1`, label: 'Service URL', value: '', isSecret: false, fieldKind: 'url' },
        { id: `f-${Date.now()}-2`, label: 'TOTP Secret', value: '', isSecret: true, fieldKind: 'totp' }
      ]);
    }
  };

  const handleAddField = () => {
    if (formFields.length >= 32) return;
    setFormFields([
      ...formFields,
      { id: `f-${Date.now()}`, label: 'Custom Field', value: '', isSecret: false, fieldKind: 'text' }
    ]);
  };

  const handleRemoveField = (id: string) => {
    setFormFields(formFields.filter(f => f.id !== id));
  };

  const handleSaveForm = async () => {
    const cleanTitle = formTitle.trim().slice(0, 160);
    if (!cleanTitle) return;
    const cleanIdentifier = formIdentifier.slice(0, 512);
    const cleanSecret = formSecret.slice(0, 16384);
    const cleanNotes = formNotes.slice(0, 32768);
    const cleanFields = formFields.slice(0, 32).map(f => ({
      ...f,
      label: f.label.slice(0, 80),
      value: f.value.slice(0, 8192),
    }));

    if (isEditing && selectedItem) {
      const updated = items.map(it => {
        if (it.id === selectedItem.id) {
          return {
            ...it,
            category: formCategory,
            title: cleanTitle,
            collectionId: formCollection,
            primaryIdentifier: cleanIdentifier,
            primarySecret: cleanSecret,
            notes: cleanNotes,
            fields: cleanFields,
            updatedAt: new Date().toISOString()
          };
        }
        return it;
      });
      await persistItems(updated);
    } else {
      const newItem: VaultItem = {
        id: `vault-item-${Date.now()}`,
        category: formCategory,
        title: cleanTitle,
        collectionId: formCollection,
        favorite: false,
        primaryIdentifier: cleanIdentifier,
        primarySecret: cleanSecret,
        notes: cleanNotes,
        fields: cleanFields,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await persistItems([newItem, ...items]);
      setSelectedItemId(newItem.id);
    }
    setIsModalOpen(false);
  };

  const toggleFavorite = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = items.map(it => it.id === id ? { ...it, favorite: !it.favorite } : it);
    await persistItems(updated);
  };

  const handleMoveToTrash = async (id: string) => {
    const updated = items.map(it => it.id === id ? { ...it, isTrash: true, deletedAt: new Date().toISOString() } : it);
    await persistItems(updated);
    if (selectedItemId === id) {
      const remaining = updated.filter(it => it.id !== id && !it.isTrash);
      if (remaining.length > 0) setSelectedItemId(remaining[0].id);
    }
  };

  const handleRestoreItem = async (id: string) => {
    const updated = items.map(it => it.id === id ? { ...it, isTrash: false, deletedAt: undefined } : it);
    await persistItems(updated);
  };

  const handlePermanentDelete = async (id: string) => {
    const updated = items.filter(it => it.id !== id);
    setConfirmPurgeId(null);
    await persistItems(updated);
    setClipboardToast({ message: 'Record permanently purged', countdown: 3 });
  };

  // Export encrypted .repose archive (plaintext JSON export is disabled)
  const handleExportVault = async () => {
    if (isTauriRuntime()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const bytes = await invoke<number[]>('export_vault_archive');
        const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `repose-backup-${new Date().toISOString().slice(0, 10)}.repose`;
        a.click();
        URL.revokeObjectURL(url);
        setClipboardToast({ message: 'Encrypted .repose backup exported', countdown: 3 });
      } catch (err) {
        setClipboardToast({ message: `Export failed: ${String(err)}`, countdown: 4 });
      }
      return;
    }
    if (!activeKey) return;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(items));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      activeKey,
      encoded
    );
    const archive = {
      magic: 'REPOSE01',
      version: 1,
      cipher: 'AES-256-GCM-ARCHIVE',
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(cipherBuf)),
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(archive)], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `repose-backup-${new Date().toISOString().slice(0, 10)}.repose`;
    a.click();
    URL.revokeObjectURL(url);
    setClipboardToast({ message: 'Encrypted .repose backup exported', countdown: 3 });
  };

  // Restore encrypted .repose archive
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (isTauriRuntime()) {
      try {
        const buf = await file.arrayBuffer();
        const { invoke } = await import('@tauri-apps/api/core');
        const mergedJson = await invoke<string>('import_vault_archive', {
          archiveBytes: Array.from(new Uint8Array(buf)),
        });
        const merged = JSON.parse(mergedJson) as VaultItem[];
        setItems(merged);
        if (!selectedItemId && merged.length > 0) setSelectedItemId(merged[0].id);
        setClipboardToast({ message: 'Encrypted .repose archive restored.', countdown: 4 });
      } catch (err) {
        setClipboardToast({ message: String(err), countdown: 5 });
      }
      return;
    }

    if (!activeKey) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const archive = JSON.parse(ev.target?.result as string);
        if (archive?.magic !== 'REPOSE01' || !Array.isArray(archive.iv) || !Array.isArray(archive.ciphertext)) {
          throw new Error('Invalid .repose archive header');
        }
        const plainBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(archive.iv) as unknown as BufferSource },
          activeKey,
          new Uint8Array(archive.ciphertext) as unknown as BufferSource
        );
        const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
        if (Array.isArray(parsed)) {
          const merged = [...items];
          for (const item of parsed) {
            if (!merged.some(m => m.id === item.id)) {
              merged.push(item);
            }
          }
          await persistItems(merged);
          setClipboardToast({ message: 'Encrypted .repose archive restored.', countdown: 4 });
        }
      } catch {
        setClipboardToast({ message: 'Decryption failed: invalid .repose archive or key.', countdown: 5 });
      }
    };
    reader.readAsText(file);
  };

  if (appModeInfo.mode === 'installer' || appModeInfo.mode === 'uninstall' || uninstallRedirect) {
    const wizardMode: 'installer' | 'uninstall' =
      uninstallRedirect || appModeInfo.mode === 'uninstall' ? 'uninstall' : 'installer';
    return (
      <InstallerWizard
        mode={wizardMode}
        defaultInstallDir={appModeInfo.defaultInstallDir}
        alreadyInstalled={appModeInfo.alreadyInstalled}
        theme={theme}
        onToggleTheme={toggleTheme}
        onCancel={uninstallRedirect ? () => setUninstallRedirect(false) : undefined}
      />
    );
  }

  const handleResetVault = async () => {
    if (isTauriRuntime()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('shred_vault_db');
      } catch {
        // Ignore if vault does not exist yet
      }
    } else {
      localStorage.removeItem('repose_salt');
    }
    localStorage.removeItem('repose_auth_mode');
    setActiveKey(null);
    setItems([]);
    setSelectedItemId('');
    setNeedsSetup(true);
    setIsLocked(true);
  };

  // Apple-grade Lock Screen
  if (isLocked) {
    return (
      <LockScreen
        os={os}
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={handleAuthenticated}
        onCompleteSetup={handleCompleteSetup}
        onResetVault={handleResetVault}
        needsSetup={needsSetup}
      />
    );
  }

  // Pure Minimalist Desktop Vault
  return (
    <div className={`h-screen w-screen flex flex-col select-none overflow-hidden transition-colors duration-150 ${
      reduceMotion ? 'repose-reduce-motion ' : ''
    }${
      isDark ? 'bg-[#090a0f] text-[#f2f2f7]' : 'bg-[#f7f8fa] text-[#1c1c1e]'
    }`}>
      
      {/* Top Cross-Platform Native Titlebar */}
      <OSTitlebar
        os={os}
        theme={theme}
        onToggleTheme={toggleTheme}
        isLocked={false}
        onLock={handleLock}
        onCommandOpen={() => setIsCommandOpen(true)}
        onCreateOpen={openCreateModal}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
      />

      {/* Main Content Area */}
      {activeTab === 'vault' ? (
        <div className="flex-1 flex overflow-hidden">
          
          {/* Column 1: Collections Sidebar (Resizable) */}
          <aside
            style={{ width: `${sidebarWidth}px` }}
            className={`border-r flex flex-col justify-between shrink-0 text-xs ${
              isDark ? 'border-zinc-800/80 bg-zinc-950/40' : 'border-zinc-200/90 bg-[#f4f5f8]'
            }`}
          >
            <div className="p-2.5 space-y-3.5">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 block opacity-50">Vault Spaces</span>
                <nav className="mt-1 space-y-0.5">
                  {COLLECTIONS.map(col => {
                    const count = items.filter(it => !it.isTrash && (col.id === 'all' || it.collectionId === col.id)).length;
                    const isSelected = selectedCollection === col.id;
                    return (
                      <button
                        key={col.id}
                        onClick={() => setSelectedCollection(col.id)}
                        className={`w-full flex items-center justify-between px-2 py-1 rounded cursor-pointer transition-colors ${
                          isSelected
                            ? (isDark ? 'bg-zinc-800 text-white font-medium' : 'bg-white text-black font-medium shadow-2xs')
                            : 'opacity-60 hover:opacity-100'
                        }`}
                      >
                        <span className="truncate">{col.name}</span>
                        <span className="text-[10px] font-mono opacity-50">{count}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 block opacity-50">Filters</span>
                <nav className="mt-1 space-y-0.5">
                  <button
                    onClick={() => setSelectedCollection('favorites')}
                    className={`w-full flex items-center justify-between px-2 py-1 rounded cursor-pointer transition-colors ${
                      selectedCollection === 'favorites'
                        ? (isDark ? 'bg-zinc-800 text-white font-medium' : 'bg-white text-black font-medium shadow-2xs')
                        : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Star className="w-3 h-3 text-amber-500" />
                      <span>Favorites</span>
                    </div>
                    <span className="text-[10px] font-mono opacity-50">
                      {items.filter(it => it.favorite && !it.isTrash).length}
                    </span>
                  </button>

                  <button
                    onClick={() => setSelectedCollection('trash')}
                    className={`w-full flex items-center justify-between px-2 py-1 rounded cursor-pointer transition-colors ${
                      selectedCollection === 'trash'
                        ? (isDark ? 'bg-zinc-800 text-white font-medium' : 'bg-white text-black font-medium shadow-2xs')
                        : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Trash2 className="w-3 h-3 opacity-60" />
                      <span>Trash</span>
                    </div>
                    <span className="text-[10px] font-mono opacity-50">
                      {items.filter(it => it.isTrash).length}
                    </span>
                  </button>
                </nav>
              </div>
            </div>

            <div className={`p-2.5 border-t text-[10px] font-mono flex justify-between items-center ${
              isDark ? 'border-zinc-800 text-zinc-500' : 'border-zinc-200 text-zinc-400'
            }`}>
              <span>AIRGAPPED DB</span>
              <span>{Math.max(0, autoLockMinutes * 60 - idleSeconds)}s idle</span>
            </div>
          </aside>

          {/* Drag Splitter 1 */}
          <div
            onMouseDown={() => { draggingPane.current = 'sidebar'; }}
            className="w-1 -ml-0.5 cursor-col-resize hover:bg-emerald-500/40 transition-colors shrink-0 z-10"
            title="Drag to resize Spaces sidebar"
          />

          {/* Column 2: Items List (Resizable) */}
          <section
            style={{ width: `${listWidth}px` }}
            className={`border-r flex flex-col shrink-0 ${
              isDark ? 'border-zinc-800/80 bg-zinc-900/20' : 'border-zinc-200/90 bg-[#fbfbfd]'
            }`}
          >
            <div className={`p-2 border-b ${isDark ? 'border-zinc-800/80 bg-zinc-950/40' : 'border-zinc-200/90 bg-white'}`}>
              <div className="relative">
                <Search className="w-3 h-3 absolute left-2.5 top-2 opacity-50" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter by title, secret, host..."
                  className={`w-full rounded pl-7 pr-2 py-1 text-xs outline-none border ${
                    isDark ? 'bg-zinc-900 border-zinc-800 text-white focus:border-zinc-600' : 'bg-zinc-100 border-zinc-200 text-black focus:border-zinc-400'
                  }`}
                />
              </div>
            </div>

            <div className={`flex-1 overflow-y-auto divide-y ${isDark ? 'divide-zinc-800/50' : 'divide-zinc-200/60'}`}>
              {filteredItems.length === 0 ? (
                <div className="p-6 text-center text-xs opacity-50">
                  No matching secrets found.
                </div>
              ) : (
                filteredItems.map(item => {
                  const isSelected = item.id === selectedItem?.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedItemId(item.id)}
                      className={`group p-2.5 transition-colors cursor-pointer relative ${
                        isSelected
                          ? (isDark ? 'bg-zinc-800/70 border-l-2 border-white text-white' : 'bg-zinc-200/80 border-l-2 border-black text-black')
                          : (isDark ? 'hover:bg-zinc-800/30 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700')
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-medium text-xs truncate">{item.title}</span>
                        <button
                          onClick={e => toggleFavorite(item.id, e)}
                          className="opacity-0 group-hover:opacity-100 cursor-pointer"
                        >
                          <Star className={`w-3 h-3 ${item.favorite ? 'text-amber-500 fill-amber-500 opacity-100' : 'opacity-40'}`} />
                        </button>
                      </div>

                      <div className="mt-1 flex items-center justify-between text-[11px] opacity-60">
                        <span className="truncate font-mono text-[10px]">
                          {item.primaryIdentifier || item.category}
                        </span>

                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          {item.primaryIdentifier && (
                            <button
                              onClick={e => { e.stopPropagation(); triggerCopy(item.primaryIdentifier!, 'Identifier'); }}
                              className={`px-1 py-0.2 rounded text-[9px] cursor-pointer ${
                                isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-800'
                              }`}
                            >
                              ID
                            </button>
                          )}
                          {item.primarySecret && (
                            <button
                              onClick={e => { e.stopPropagation(); triggerCopy(item.primarySecret!, 'Secret'); }}
                              className={`px-1 py-0.2 rounded text-[9px] cursor-pointer font-medium ${
                                isDark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-black text-white hover:bg-zinc-800'
                              }`}
                            >
                              Key
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Drag Splitter 2 */}
          <div
            onMouseDown={() => { draggingPane.current = 'list'; }}
            className="w-1 -ml-0.5 cursor-col-resize hover:bg-emerald-500/40 transition-colors shrink-0 z-10"
            title="Drag to resize Record list"
          />

          {/* Column 3: Full Secret Record Inspector */}
          <main className="flex-1 min-w-0 flex flex-col overflow-y-auto justify-between">
            {selectedItem ? (
              <div key={selectedItem.id} className="w-full p-5 space-y-4 repose-enter">
                
                {/* Header */}
                <div className={`flex items-start justify-between pb-3.5 border-b ${
                  isDark ? 'border-zinc-800' : 'border-zinc-200'
                }`}>
                  <div>
                    <h2 className="text-sm font-semibold tracking-tight">{selectedItem.title}</h2>
                    <div className="flex items-center gap-2 mt-0.5 text-[11px] opacity-50 font-mono">
                      <span className="uppercase">{selectedItem.category}</span>
                      <span>•</span>
                      <span>Updated {new Date(selectedItem.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {selectedItem.isTrash ? (
                      <>
                        <button
                          onClick={() => handleRestoreItem(selectedItem.id)}
                          className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs flex items-center gap-1 cursor-pointer"
                        >
                          <Undo className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                        {confirmPurgeId === selectedItem.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handlePermanentDelete(selectedItem.id)}
                              className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium cursor-pointer"
                            >
                              Confirm Purge
                            </button>
                            <button
                              onClick={() => setConfirmPurgeId(null)}
                              className={`px-2 py-1 rounded text-xs cursor-pointer ${
                                isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'
                              }`}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmPurgeId(selectedItem.id)}
                            className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Purge Forever</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => openEditModal(selectedItem)}
                          className={`p-1.5 rounded border cursor-pointer ${
                            isDark ? 'border-zinc-800 hover:bg-zinc-800 text-zinc-300' : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
                          }`}
                          title="Edit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleMoveToTrash(selectedItem.id)}
                          className={`p-1.5 rounded border cursor-pointer ${
                            isDark ? 'border-zinc-800 hover:bg-rose-500/10 text-zinc-400 hover:text-rose-400' : 'border-zinc-200 hover:bg-rose-50 text-zinc-600 hover:text-rose-600'
                          }`}
                          title="Move to Trash"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Secret Fields */}
                <div className="space-y-3">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {selectedItem.primaryIdentifier && (
                    <div className={`p-3 rounded-lg border flex items-center justify-between min-w-0 ${
                      isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
                    }`}>
                      <div className="min-w-0 mr-3">
                        <span className="text-[11px] font-medium block opacity-55">Username / Host</span>
                        <span className="text-xs font-mono mt-0.5 block truncate select-all">{selectedItem.primaryIdentifier}</span>
                      </div>
                      <button
                        onClick={() => triggerCopy(selectedItem.primaryIdentifier!, 'Identifier', 'id-btn')}
                        className={`px-2.5 py-1 rounded text-xs flex items-center gap-1 cursor-pointer shrink-0 ${
                          isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-800'
                        }`}
                      >
                        {copiedId === 'id-btn' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId === 'id-btn' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}

                  {selectedItem.primarySecret && (
                    <div className={`p-3 rounded-lg border flex items-center justify-between min-w-0 ${
                      isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
                    }`}>
                      <div className="flex-1 mr-3 min-w-0">
                        <span className="text-[11px] font-medium block opacity-55">Password / Key</span>
                        <span className="text-xs font-mono mt-0.5 block select-all truncate">
                          {revealedSecrets[selectedItem.id] ? selectedItem.primarySecret : '••••••••••••••••••••••••'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => setRevealedSecrets(p => ({ ...p, [selectedItem.id]: !p[selectedItem.id] }))}
                          className={`p-1.5 rounded cursor-pointer ${
                            isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600'
                          }`}
                        >
                          {revealedSecrets[selectedItem.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => triggerCopy(selectedItem.primarySecret!, 'Secret', 'sec-btn')}
                          className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                            isDark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-black text-white hover:bg-zinc-800'
                          }`}
                        >
                          {copiedId === 'sec-btn' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === 'sec-btn' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                  </div>

                  {/* Custom Structured Fields for any format */}
                  {selectedItem.fields && selectedItem.fields.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <span className="text-[10px] font-mono uppercase tracking-wider block opacity-50">Structured Fields</span>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {selectedItem.fields.map(field => {
                          const isTotp = field.fieldKind === 'totp';
                          const totpData = isTotp ? generateMockTotp(field.value) : null;
                          return (
                            <div
                              key={field.id}
                              className={`p-2.5 rounded-lg border flex items-center justify-between ${
                                isDark ? 'bg-zinc-900/30 border-zinc-800/80' : 'bg-zinc-50 border-zinc-200'
                              }`}
                            >
                              <div className="min-w-0 mr-2 flex-1">
                                <span className="text-[10px] font-mono opacity-50 block uppercase truncate">{field.label}</span>
                                {isTotp && totpData ? (
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-sm font-mono font-bold tracking-wider text-emerald-500">{totpData.code}</span>
                                    <span className="text-[10px] font-mono opacity-50">{totpData.secondsLeft}s</span>
                                  </div>
                                ) : (
                                  <span className="text-xs font-mono mt-0.5 block truncate select-all">
                                    {field.isSecret && !revealedSecrets[field.id] ? '••••••••' : field.value}
                                  </span>
                                )}
                              </div>

                              <button
                                onClick={() => {
                                  const textToCopy = isTotp && totpData ? totpData.code.replace(/\s+/g, '') : field.value;
                                  triggerCopy(textToCopy, field.label, field.id);
                                }}
                                className={`px-2 py-0.5 rounded text-[11px] cursor-pointer shrink-0 ${
                                  isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300' : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-800'
                                }`}
                              >
                                {copiedId === field.id ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Notes */}
                  {selectedItem.notes && (
                    <div className={`p-3.5 rounded-lg border ${
                      isDark ? 'bg-zinc-900/40 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
                    }`}>
                      <span className="text-[11px] font-medium block mb-1 opacity-55">Notes</span>
                      <pre className="text-xs font-sans whitespace-pre-wrap leading-relaxed opacity-90">{selectedItem.notes}</pre>
                    </div>
                  )}
                </div>

                {/* Record Status Footer */}
                <div className={`pt-3 mt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-50 ${
                  isDark ? 'border-zinc-800/70' : 'border-zinc-200'
                }`}>
                  <span>Encrypted locally</span>
                  <span>Offline</span>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-xs">
                <span className="opacity-50">
                  {items.length === 0 ? 'Your vault is empty' : 'Select a record from the vault'}
                </span>
                {items.length === 0 && (
                  <button
                    onClick={openCreateModal}
                    className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer ${
                      isDark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-black text-white hover:bg-zinc-800'
                    }`}
                  >
                    + Create First Record
                  </button>
                )}
              </div>
            )}
          </main>
        </div>
      ) : activeTab === 'settings' ? (
        /* Settings Tab */
        <div className="flex-1 p-6 w-full max-w-4xl mx-auto space-y-4 overflow-y-auto text-xs repose-enter">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Settings</h2>
            <p className="text-xs opacity-50 mt-0.5">Vault preferences, backups, and updates.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className={`p-4 rounded-lg border space-y-3 ${
            isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="font-medium block">Auto-Lock Timeout</span>
                <span className="opacity-50 text-[11px]">Lock vault after inactivity</span>
              </div>
              <CustomSelect
                value={autoLockMinutes}
                isDark={isDark}
                onChange={setAutoLockMinutes}
                options={[
                  { value: 1, label: '1 Minute' },
                  { value: 5, label: '5 Minutes' },
                  { value: 15, label: '15 Minutes' },
                  { value: 0, label: 'Disabled' },
                ]}
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-800/40">
              <div>
                <span className="font-medium block">Clipboard Auto-Clear</span>
                <span className="opacity-50 text-[11px]">Clear copied secrets automatically</span>
              </div>
              <CustomSelect
                value={clipboardClearSeconds}
                isDark={isDark}
                onChange={val => {
                  setClipboardClearSeconds(val);
                  localStorage.setItem('repose_clip_clear', String(val));
                }}
                options={[
                  { value: 10, label: '10 Seconds' },
                  { value: 25, label: '25 Seconds' },
                  { value: 60, label: '60 Seconds' },
                  { value: 0, label: 'Manual Only' },
                ]}
              />
            </div>
          </div>

          <div className={`p-4 rounded-lg border space-y-3 ${
            isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <span className="font-medium block">Window &amp; Motion</span>
            <div className="flex items-center justify-between text-[11px]">
              <span className="opacity-80">Lock &amp; minimize to tray on close</span>
              <CustomToggle
                checked={closeToTray}
                onChange={next => {
                  setCloseToTray(next);
                  localStorage.setItem('repose_close_to_tray', String(next));
                }}
                isDark={isDark}
              />
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="opacity-80">Reduce motion</span>
              <CustomToggle
                checked={reduceMotion}
                isDark={isDark}
                onChange={next => {
                  setReduceMotion(next);
                  localStorage.setItem('repose_reduce_motion', String(next));
                }}
              />
            </div>
          </div>
          </div>

          <div className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <div>
              <span className="font-medium block">Encrypted Vault Backup (.repose)</span>
              <span className="opacity-50 text-[11px] block mt-0.5">
                Plaintext JSON export disabled. Backups use encrypted REPOSE01 archives.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleExportVault}
                className={`px-3 py-1.5 rounded font-medium flex items-center gap-1.5 cursor-pointer text-xs ${
                  isDark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-black text-white hover:bg-zinc-800'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .repose</span>
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className={`px-3 py-1.5 rounded border font-medium flex items-center gap-1.5 cursor-pointer text-xs ${
                  isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white' : 'bg-zinc-100 border-zinc-200 text-zinc-700 hover:text-black'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore .repose</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".repose"
                className="hidden"
                onChange={handleImportFile}
              />
            </div>
          </div>

          {/* Opt-In Update Checker (Off by default — preserves zero-network invariant) */}
          <div className={`p-4 rounded-lg border space-y-2.5 ${
            isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="font-medium block">Auto-Update (github.com)</span>
                <span className="opacity-50 text-[11px]">
                  Off by default. Turn on only if you want automatic SHA-256 verified updates.
                </span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <CustomToggle
                  checked={allowUpdateCheck}
                  isDark={isDark}
                  title="Allow manual update checks"
                  onChange={next => {
                    setAllowUpdateCheck(next);
                    localStorage.setItem('repose_allow_updates', String(next));
                    if (!next) setUpdateStatus(null);
                  }}
                />
                <button
                  disabled={!allowUpdateCheck || updateStatus?.checking}
                  onClick={async () => {
                    setUpdateStatus({ checking: true, message: 'Checking GitHub Releases...' });
                    if (!isTauriRuntime()) {
                      setUpdateStatus({
                        checking: false,
                        message: 'v1.0.8 is the latest release (browser preview mode).',
                      });
                      return;
                    }
                    try {
                      const { invoke } = await import('@tauri-apps/api/core');
                      const res = await invoke<{
                        current_version: string;
                        latest_version: string;
                        update_available: boolean;
                        setup_url?: string;
                        setup_name?: string;
                        sha256sums_url?: string;
                      }>('check_for_updates');
                      setUpdateStatus({
                        checking: false,
                        latestVersion: res.latest_version,
                        updateAvailable: res.update_available,
                        setupUrl: res.setup_url,
                        setupName: res.setup_name,
                        sha256sumsUrl: res.sha256sums_url,
                        message: res.update_available
                          ? `Update available: ${res.latest_version}`
                          : `Up to date (v${res.current_version}).`,
                      });
                    } catch (err) {
                      setUpdateStatus({ checking: false, message: String(err) });
                    }
                  }}
                  className={`px-3 py-1.5 rounded border text-xs font-medium cursor-pointer disabled:opacity-40 ${
                    isDark ? 'border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700' : 'border-zinc-300 bg-zinc-100 text-zinc-800 hover:bg-zinc-200'
                  }`}
                >
                  {updateStatus?.checking ? 'Checking...' : 'Check for Updates'}
                </button>
              </div>
            </div>

            {updateStatus && (
              <div className="space-y-2 pt-2 border-t border-zinc-800/40">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="opacity-80">{updateProgress ? updateProgress.detail : updateStatus.message}</span>
                  {updateStatus.updateAvailable && !updateProgress && updateStatus.setupUrl && updateStatus.sha256sumsUrl && updateStatus.setupName && (
                    <button
                      onClick={async () => {
                        setUpdateProgress({ stage: 'downloading', percent: 5, detail: 'Starting verified download...' });
                        try {
                          const { invoke } = await import('@tauri-apps/api/core');
                          const msg = await invoke<string>('install_verified_update', {
                            setupUrl: updateStatus.setupUrl,
                            sha256sumsUrl: updateStatus.sha256sumsUrl,
                            setupName: updateStatus.setupName,
                          });
                          setUpdateStatus({ checking: false, message: msg });
                        } catch (err) {
                          setUpdateProgress(null);
                          setUpdateStatus({ checking: false, message: String(err) });
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      Verify SHA-256 &amp; Update
                    </button>
                  )}
                  {updateProgress && (
                    <span className="text-emerald-400 font-semibold">{updateProgress.percent}%</span>
                  )}
                </div>
                {updateProgress && (
                  <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200 ease-out rounded-full"
                      style={{ width: `${updateProgress.percent}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className={`p-4 rounded-lg border flex items-center justify-between gap-4 ${
            isDark ? 'bg-zinc-900/30 border-rose-900/30' : 'bg-rose-50/50 border-rose-200'
          }`}>
            <div>
              <span className="font-medium text-rose-500 block">Shred Local Database</span>
              <p className="opacity-50 text-[11px]">Wipes all encrypted records permanently from this computer.</p>
            </div>
            {confirmShred ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setConfirmShred(false)}
                  className={`px-2.5 py-1 rounded border text-xs cursor-pointer ${
                    isDark ? 'border-zinc-700 text-zinc-300' : 'border-zinc-300 text-zinc-700'
                  }`}
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    if (isTauriRuntime()) {
                      try {
                        const { invoke } = await import('@tauri-apps/api/core');
                        await invoke('shred_vault_db');
                      } catch {
                        // Ensure UI resets regardless
                      }
                    }
                    await wipeVaultDatabase();
                    window.location.reload();
                  }}
                  className="px-3 py-1 rounded bg-rose-600 text-white hover:bg-rose-500 cursor-pointer font-medium text-xs"
                >
                  Confirm Shred
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmShred(true)}
                className="px-3 py-1.5 rounded bg-rose-600/10 text-rose-500 border border-rose-500/20 hover:bg-rose-600/20 cursor-pointer font-medium shrink-0"
              >
                Shred Database
              </button>
            )}
          </div>

          <div className={`p-4 rounded-lg border flex items-center justify-between gap-4 ${
            isDark ? 'bg-zinc-900/30 border-rose-900/30' : 'bg-rose-50/50 border-rose-200'
          }`}>
            <div>
              <span className="font-medium text-rose-500 block">Uninstall Repose</span>
              <p className="opacity-50 text-[11px]">
                Open the uninstaller to remove Repose, shortcuts, registry keys, cache, and temp files.
              </p>
            </div>
            <button
              onClick={() => setUninstallRedirect(true)}
              className="px-3 py-1.5 rounded bg-rose-600/10 text-rose-500 border border-rose-500/20 hover:bg-rose-600/20 cursor-pointer font-medium shrink-0"
            >
              Uninstall App
            </button>
          </div>

          <div className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] ${
            isDark ? 'bg-zinc-900/30 border-zinc-800/80 text-zinc-400' : 'bg-zinc-50 border-zinc-200 text-zinc-600'
          }`}>
            <div>
              <span className={`font-semibold block ${isDark ? 'text-zinc-200' : 'text-zinc-900'}`}>
                Repose v1.0.8 — Created by Atharva Patil, P4inz Interactive Labs
              </span>
              <span>
                Copyright © 2026 Atharva Patil. Free software under GNU GPL v3.0 (with §7 credit &amp; naming terms).
              </span>
            </div>
            <span className="font-mono text-[10px] opacity-75 shrink-0">
              github.com/p4inz-code/repose-vault
            </span>
          </div>
        </div>
      ) : (
        /* About & Legal Page */
        <div className="flex-1 p-6 w-full max-w-4xl mx-auto space-y-4 overflow-y-auto text-xs repose-enter">
          <div className={`p-5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isDark ? 'bg-zinc-900/60 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <div className="flex items-center gap-3.5">
              <ReposeLogo size={40} />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight">Repose</h2>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono border ${
                    isDark ? 'bg-zinc-950 border-zinc-800 text-zinc-400' : 'bg-zinc-100 border-zinc-200 text-zinc-600'
                  }`}>
                    v1.0.8
                  </span>
                </div>
                <p className="text-xs opacity-60 mt-0.5">
                  Created by Atharva Patil, P4inz Interactive Labs
                </p>
                <p className="text-[11px] font-mono opacity-50 mt-0.5">
                  Copyright © 2026 Atharva Patil — Free Software under GNU GPL v3.0
                </p>
              </div>
            </div>
            <div className="text-left sm:text-right font-mono text-[10px] opacity-70 space-y-0.5">
              <span className="block">SPDX: GPL-3.0-only</span>
              <span className="block">github.com/p4inz-code/repose-vault</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className={`p-4 rounded-lg border space-y-2 ${
              isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
            }`}>
              <span className="font-semibold block">License &amp; Appropriate Legal Notices (GPLv3)</span>
              <p className="opacity-70 text-[11px] leading-relaxed">
                This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, version 3 (<code>LICENSE</code>).
              </p>
              <p className="opacity-55 text-[10px] font-mono leading-relaxed pt-1 border-t border-zinc-800/40">
                NO WARRANTY: THIS PROGRAM IS PROVIDED &ldquo;AS IS&rdquo; WITHOUT WARRANTY OF ANY KIND, EITHER EXPRESSED OR IMPLIED (GPLv3 §15–16).
              </p>
            </div>

            <div className={`p-4 rounded-lg border space-y-2 ${
              isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
            }`}>
              <span className="font-semibold block">Brand &amp; Credit Terms (GPLv3 §7)</span>
              <ul className="space-y-1 text-[11px] opacity-75">
                <li><strong>§7(b) Credit:</strong> Keep author attribution (&ldquo;Created by Atharva Patil, P4inz Interactive Labs&rdquo;) and source link.</li>
                <li><strong>§7(c) Origin:</strong> Modified versions must be clearly marked as modified.</li>
                <li><strong>§7(e) Naming:</strong> The license gives you the code, not the <strong>Repose</strong> name or squircle logo mark.</li>
              </ul>
            </div>
          </div>

          <div className={`p-4 rounded-lg border space-y-2.5 ${
            isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200 shadow-2xs'
          }`}>
            <span className="font-semibold block">Third-Party Open-Source Notices</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className={`p-2 rounded border ${isDark ? 'bg-zinc-950/60 border-zinc-800/80' : 'bg-zinc-50 border-zinc-200'}`}>
                <span className="font-medium block">Tauri v2 (tauri, wry, tao)</span>
                <span className="font-mono text-[10px] opacity-60">Apache-2.0 OR MIT</span>
              </div>
              <div className={`p-2 rounded border ${isDark ? 'bg-zinc-950/60 border-zinc-800/80' : 'bg-zinc-50 border-zinc-200'}`}>
                <span className="font-medium block">RustCrypto (argon2, chacha20poly1305, zeroize)</span>
                <span className="font-mono text-[10px] opacity-60">Apache-2.0 OR MIT</span>
              </div>
              <div className={`p-2 rounded border ${isDark ? 'bg-zinc-950/60 border-zinc-800/80' : 'bg-zinc-50 border-zinc-200'}`}>
                <span className="font-medium block">React 19, Vite, Tailwind CSS, Lucide</span>
                <span className="font-mono text-[10px] opacity-60">MIT / ISC</span>
              </div>
              <div className={`p-2 rounded border ${isDark ? 'bg-zinc-950/60 border-zinc-800/80' : 'bg-zinc-50 border-zinc-200'}`}>
                <span className="font-medium block">Inter &amp; JetBrains Mono Fonts</span>
                <span className="font-mono text-[10px] opacity-60">SIL Open Font License 1.1</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Universal New / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-2xs flex items-center justify-center p-4 z-50">
          <div className={`rounded-xl border max-w-lg w-full p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto repose-modal-in ${
            isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200 shadow-xl'
          }`}>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider">
                {isEditing ? 'Edit Secret Record' : 'Create New Record'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="opacity-50 hover:opacity-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="opacity-50 mb-1 block">Category</label>
                  <CustomSelect
                    value={formCategory}
                    isDark={isDark}
                    fullWidth={true}
                    onChange={val => handleCategoryChange(val as ItemCategory)}
                    options={[
                      { value: 'login', label: 'Account Credential' },
                      { value: 'server', label: 'Server / SSH Node' },
                      { value: 'database', label: 'Database Cluster' },
                      { value: 'token', label: 'API Key / Token' },
                      { value: 'card', label: 'Payment Card' },
                      { value: 'identity', label: 'Identity Record' },
                      { value: 'recovery', label: 'Recovery Seed / Key' },
                    ]}
                  />
                </div>
                <div>
                  <label className="opacity-50 mb-1 block">Vault Space</label>
                  <CustomSelect
                    value={formCollection}
                    isDark={isDark}
                    fullWidth={true}
                    onChange={setFormCollection}
                    options={COLLECTIONS.filter(c => c.id !== 'all').map(c => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                </div>
              </div>

              <div>
                <label className="opacity-50 mb-1 block">Record Title</label>
                <input
                  type="text"
                  placeholder="e.g. Production Cluster SSH, AWS Root..."
                  value={formTitle}
                  onChange={e => setFormTitle(e.target.value)}
                  autoFocus
                  className={`w-full rounded px-2.5 py-1.5 outline-none border ${
                    isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-black'
                  }`}
                />
              </div>

              <div>
                <label className="opacity-50 mb-1 block">Identifier (Username, IP, Host, Cardholder)</label>
                <input
                  type="text"
                  placeholder="e.g. admin, 10.0.4.1, root@domain"
                  value={formIdentifier}
                  onChange={e => setFormIdentifier(e.target.value)}
                  className={`w-full rounded px-2.5 py-1.5 outline-none border font-mono ${
                    isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-black'
                  }`}
                />
              </div>

              <div>
                <label className="opacity-50 mb-1 block">Secret Payload (Password, Private Key, Token, PIN)</label>
                <textarea
                  rows={2}
                  placeholder="Secret payload..."
                  value={formSecret}
                  onChange={e => setFormSecret(e.target.value)}
                  className={`w-full rounded px-2.5 py-1.5 outline-none border font-mono ${
                    isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-black'
                  }`}
                />
              </div>

              {/* Dynamic custom fields */}
              <div className="space-y-2 pt-2 border-t border-black/5 dark:border-white/5">
                <div className="flex items-center justify-between">
                  <span className="font-mono uppercase text-[10px] opacity-50">Custom Structured Fields</span>
                  <button
                    type="button"
                    onClick={handleAddField}
                    className="text-[11px] underline cursor-pointer"
                  >
                    + Add Field
                  </button>
                </div>

                {formFields.map((field, idx) => (
                  <div key={field.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Label"
                      value={field.label}
                      onChange={e => {
                        const next = [...formFields];
                        next[idx].label = e.target.value;
                        setFormFields(next);
                      }}
                      className={`w-1/3 rounded px-2 py-1 outline-none border text-xs ${
                        isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-black'
                      }`}
                    />
                    <input
                      type="text"
                      placeholder="Value"
                      value={field.value}
                      onChange={e => {
                        const next = [...formFields];
                        next[idx].value = e.target.value;
                        setFormFields(next);
                      }}
                      className={`flex-1 rounded px-2 py-1 outline-none border text-xs font-mono ${
                        isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-black'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveField(field.id)}
                      className="p-1 opacity-50 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="opacity-50 mb-1 block">Documentation / Markdown Notes</label>
                <textarea
                  rows={2}
                  placeholder="Internal notes, recovery paths..."
                  value={formNotes}
                  onChange={e => setFormNotes(e.target.value)}
                  className={`w-full rounded px-2.5 py-1.5 outline-none border font-mono ${
                    isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-black'
                  }`}
                />
              </div>
            </div>

            <div className={`pt-3 border-t flex items-center justify-end gap-2 text-xs ${
              isDark ? 'border-zinc-800' : 'border-zinc-200'
            }`}>
              <button
                onClick={() => setIsModalOpen(false)}
                className={`px-3 py-1.5 rounded cursor-pointer ${
                  isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-700'
                }`}
              >
                Cancel
              </button>
              <button
                onClick={handleSaveForm}
                className={`px-4 py-1.5 rounded font-medium cursor-pointer ${
                  isDark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-black text-white hover:bg-zinc-800'
                }`}
              >
                {isEditing ? 'Save Changes' : 'Save Record'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Command Palette */}
      {isCommandOpen && (
        <div
          onClick={() => setIsCommandOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-start justify-center pt-20 p-4 z-50"
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`rounded-xl border max-w-lg w-full p-2.5 shadow-2xl repose-modal-in ${
              isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'
            }`}
          >
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 absolute left-3 opacity-50" />
              <input
                ref={commandRef}
                type="text"
                value={commandQuery}
                onChange={e => setCommandQuery(e.target.value)}
                placeholder="Jump to any secret or space..."
                className={`w-full rounded pl-8 pr-12 py-1.5 text-xs outline-none border ${
                  isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-black'
                }`}
              />
              <kbd className="absolute right-2.5 text-[9px] font-mono opacity-40">ESC</kbd>
            </div>
            <div className={`mt-2 divide-y text-xs max-h-64 overflow-y-auto ${isDark ? 'divide-zinc-800/70' : 'divide-zinc-200'}`}>
              {items
                .filter(it => !it.isTrash && (
                  !commandQuery ||
                  it.title.toLowerCase().includes(commandQuery.toLowerCase()) ||
                  (it.primaryIdentifier && it.primaryIdentifier.toLowerCase().includes(commandQuery.toLowerCase()))
                ))
                .slice(0, 6)
                .map(it => (
                  <div
                    key={it.id}
                    onClick={() => {
                      setActiveTab('vault');
                      setSelectedCollection('all');
                      setSelectedItemId(it.id);
                      setIsCommandOpen(false);
                    }}
                    className={`p-2 rounded cursor-pointer flex items-center justify-between ${
                      isDark ? 'hover:bg-zinc-800 text-zinc-200' : 'hover:bg-zinc-100 text-zinc-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-medium block truncate">{it.title}</span>
                      {it.primaryIdentifier && (
                        <span className="text-[10px] font-mono opacity-50 truncate block">{it.primaryIdentifier}</span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono uppercase opacity-40 ml-2 shrink-0">{it.category}</span>
                  </div>
                ))}
              <div
                onClick={() => { openCreateModal(); setIsCommandOpen(false); }}
                className={`p-2 rounded cursor-pointer flex items-center justify-between ${
                  isDark ? 'hover:bg-zinc-800 text-white' : 'hover:bg-zinc-100 text-black'
                }`}
              >
                <span>New Secret Record...</span>
                <kbd className="text-[10px] font-mono opacity-50">{os === 'macos' ? '⌘N' : 'Ctrl+N'}</kbd>
              </div>
              <div
                onClick={() => { handleLock(); }}
                className="p-2 rounded hover:bg-rose-500/10 cursor-pointer flex items-center justify-between text-rose-500"
              >
                <span>Lock Vault Immediately</span>
                <kbd className="text-[10px] font-mono opacity-50">{os === 'macos' ? '⌘L' : 'Ctrl+L'}</kbd>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Non-Intrusive Update Pill with Progress Bar */}
      {updateStatus?.updateAvailable && updateStatus.setupUrl && updateStatus.sha256sumsUrl && updateStatus.setupName && (
        <div className={`fixed bottom-4 left-4 rounded-lg px-3 py-2 shadow-xl flex flex-col gap-1.5 z-50 text-xs border min-w-[240px] repose-modal-in ${
          isDark ? 'bg-zinc-900 border-emerald-800/60 text-zinc-100' : 'bg-white border-emerald-300 text-zinc-900'
        }`}>
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="font-medium">
                {updateProgress ? updateProgress.detail : `${updateStatus.latestVersion} available`}
              </span>
            </div>
            {!updateProgress ? (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={async () => {
                    setUpdateProgress({ stage: 'downloading', percent: 5, detail: 'Starting verified download...' });
                    try {
                      const { invoke } = await import('@tauri-apps/api/core');
                      await invoke('install_verified_update', {
                        setupUrl: updateStatus.setupUrl,
                        sha256sumsUrl: updateStatus.sha256sumsUrl,
                        setupName: updateStatus.setupName,
                      });
                    } catch (err) {
                      setUpdateProgress(null);
                      setClipboardToast({ message: String(err), countdown: 5 });
                    }
                  }}
                  className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium cursor-pointer text-[11px]"
                >
                  Verify &amp; Update
                </button>
                <button
                  onClick={() => setUpdateStatus(null)}
                  className="opacity-40 hover:opacity-100 cursor-pointer"
                  title="Dismiss"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <span className="font-mono text-[11px] text-emerald-400 font-semibold">{updateProgress.percent}%</span>
            )}
          </div>
          {updateProgress && (
            <div className={`w-full h-1 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
              <div
                className="h-full bg-emerald-500 transition-all duration-200 ease-out rounded-full"
                style={{ width: `${updateProgress.percent}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Toast */}
      {clipboardToast && (
        <div className={`fixed bottom-4 right-4 rounded-lg px-3 py-2 shadow-xl flex items-center gap-2 z-50 text-xs border ${
          isDark ? 'bg-zinc-900 border-zinc-800 text-white' : 'bg-white border-zinc-200 text-black'
        }`}>
          <div className="w-4 h-4 rounded-full bg-zinc-500/20 flex items-center justify-center font-mono font-bold text-[9px]">
            {clipboardToast.countdown}
          </div>
          <span className="opacity-90">
            {clipboardToast.message} <strong className="font-mono">{clipboardToast.countdown}s</strong>
          </span>
          <button onClick={() => setClipboardToast(null)} className="opacity-40 hover:opacity-100 ml-1 cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
