import { AnimatePresence, motion } from 'framer-motion';
import { X, ExternalLink } from 'lucide-react';

/* Siri-style action surfaces:
   - MediaPanel: in-app interface (e.g. embedded YouTube player) sliding in
     from the right when a voice/text command opens media.
   - ActionSheet: a slim bottom sheet confirming an action is being
     performed ("Opening YouTube…"), auto-dismissing. */
export interface MediaPanelState { title: string; embedUrl: string; openUrl: string }
export interface ActionSheetState {
  title: string;
  line: string;
  /** When set (pop-up was blocked), renders a real anchor the user can tap — a trusted click that genuinely opens. */
  href?: string;
  actionLabel?: string;
}

export function MediaPanel({ panel, onClose }: { panel: MediaPanelState | null; onClose: () => void }) {
  return (
    <AnimatePresence>
      {panel && (
        <>
          <motion.div className="drawer-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }} onClick={onClose} aria-hidden />
          <motion.aside className="media-panel" aria-label={panel.title}
            initial={{ x: '104%' }} animate={{ x: 0 }} exit={{ x: '104%' }} transition={{ duration: 0.28, ease: 'easeOut' }}>
            <div className="drawer-head media-panel-head">
              <span className="drawer-title">{panel.title}</span>
              <span className="media-panel-actions">
                <a className="icon-btn" href={panel.openUrl} target="_blank" rel="noreferrer noopener"
                  aria-label={`Open ${panel.title} in a new tab`} title="Open in new tab">
                  <ExternalLink size={16} />
                </a>
                <button type="button" className="icon-btn" onClick={onClose} aria-label="Close panel"><X size={17} /></button>
              </span>
            </div>
            <iframe
              className="media-frame"
              src={panel.embedUrl}
              title={panel.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export function ActionSheet({ sheet }: { sheet: ActionSheetState | null }) {
  return (
    <AnimatePresence>
      {sheet && (
        <motion.div className="action-sheet" role="status"
          initial={{ opacity: 0, y: 18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}>
          <span className="action-sheet-dot" aria-hidden />
          <span className="action-sheet-text">
            <strong>{sheet.title}</strong>
            <small>{sheet.line}</small>
          </span>
          {sheet.href && (
            <a className="action-sheet-btn" href={sheet.href} target="_blank" rel="noopener noreferrer">
              {sheet.actionLabel ?? 'Open'}
            </a>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
