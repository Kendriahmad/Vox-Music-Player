import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, RotateCcw, Trash2, X } from 'lucide-react';
import { fitImageFileToSquareDataUrl } from '../../services/ImageCropper';
import type { Playlist, ThemeMode, Track } from '../../types/player';
import { PlaylistThumbnail } from './PlaylistThumbnail';
import styles from './PlaylistEditDialog.module.css';

export interface PlaylistSavePayload {
  readonly name: string;
  readonly description: string;
  readonly coverUrl?: string | null;
  readonly resetCover?: boolean;
}

interface PlaylistEditDialogProps {
  readonly open: boolean;
  readonly mode: 'create' | 'edit';
  readonly playlist: Playlist | null;
  readonly playlistTracks: readonly Track[];
  readonly libraryTracks: readonly Track[];
  readonly theme: ThemeMode;
  readonly onSave: (payload: PlaylistSavePayload) => void;
  readonly onDelete?: (playlistId: string) => void;
  readonly onClose: () => void;
}

/**
 * Native accessible <dialog> for creating or editing a playlist (thumbnail, name,
 * description, and safe delete). Renders as a centered modal on desktop and a
 * thumb-friendly bottom sheet on mobile (<= 768px).
 */
export const PlaylistEditDialog: React.FC<PlaylistEditDialogProps> = React.memo(
  ({
    open,
    mode,
    playlist,
    playlistTracks,
    libraryTracks,
    theme,
    onSave,
    onDelete,
    onClose,
  }) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const titleId = useId();
    const nameInputId = useId();
    const descInputId = useId();
    const deleteHintId = useId();

    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [draftCoverUrl, setDraftCoverUrl] = useState<string | null>(null);
    const [resetRequested, setResetRequested] = useState(false);
    const [isReadingImage, setIsReadingImage] = useState(false);
    const [imageError, setImageError] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);

    useEffect(() => {
      if (!open) return;
      if (mode === 'edit' && playlist) {
        setName(playlist.name);
        setDescription(playlist.description);
        setDraftCoverUrl(playlist.customCover ? playlist.coverUrl : null);
      } else {
        setName('');
        setDescription('');
        setDraftCoverUrl(null);
      }
      setResetRequested(false);
      setImageError(null);
      setConfirmDelete(false);
    }, [open, mode, playlist]);

    useEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;

      if (open && !dialog.open) {
        dialog.showModal();
      } else if (!open && dialog.open) {
        dialog.close();
      }
    }, [open]);

    // Light-dismiss backdrop fallback when native closedby="any" is unavailable
    useEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog || !open) return;

      let pressedOutside = false;
      const isOutside = (e: PointerEvent): boolean => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };

      const onPointerDown = (e: PointerEvent): void => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent): void => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };

      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      return () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }, [open]);

    const candidateCovers = useMemo(() => {
      const result: Array<{ readonly url: string; readonly label: string }> = [];
      const seen = new Set<string>();
      const sourceList = [...playlistTracks, ...libraryTracks];
      for (const track of sourceList) {
        if (!track.coverUrl || seen.has(track.coverUrl)) continue;
        seen.add(track.coverUrl);
        result.push({ url: track.coverUrl, label: track.title });
        if (result.length >= 10) break;
      }
      return result;
    }, [playlistTracks, libraryTracks]);

    const playlistTrackCovers = useMemo(
      () => playlistTracks.map((t) => t.coverUrl),
      [playlistTracks]
    );

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = '';
      if (!file) return;
      setIsReadingImage(true);
      setImageError(null);
      try {
        const fitted = await fitImageFileToSquareDataUrl(file, 512);
        setDraftCoverUrl(fitted);
        setResetRequested(false);
      } catch {
        setImageError('Could not read that image. Try a JPG, PNG, or WebP file.');
      } finally {
        setIsReadingImage(false);
      }
    };

    const handleSubmit = (e: React.FormEvent): void => {
      e.preventDefault();
      const trimmedName = name.trim();
      if (!trimmedName && mode === 'edit') return;

      onSave({
        name: trimmedName,
        description: description.trim(),
        coverUrl: resetRequested ? null : draftCoverUrl,
        resetCover: resetRequested,
      });
      onClose();
    };

    const themeClass =
      theme === 'light'
        ? styles.light
        : theme === 'dark'
          ? styles.dark
          : theme === 'cobalt'
            ? styles.cobalt
            : theme === 'brutalist'
              ? styles.brutalist
              : styles.themed;

    const hasCustomPreview = Boolean(draftCoverUrl && !resetRequested);

    return (
      <dialog
        ref={dialogRef}
        className={`${styles.dialog} ${themeClass}`}
        aria-labelledby={titleId}
        {...({ closedby: 'any' } as Record<string, string>)}
        onClose={() => {
          if (dialogRef.current) {
            dialogRef.current.returnValue = '';
          }
          onClose();
        }}
      >
        <div className={styles.sheetHandle} aria-hidden="true" />

        <div className={styles.header}>
          <h1 id={titleId} className={styles.title}>
            {mode === 'create' ? 'New playlist' : 'Edit playlist'}
          </h1>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={() => dialogRef.current?.close()}
            aria-label="Close playlist editor"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>

        <form className={styles.form} onSubmit={handleSubmit}>
          {/* Cover / Thumbnail Editor */}
          <div className={styles.coverSection}>
            <button
              type="button"
              className={styles.previewBtn}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload playlist thumbnail image"
            >
              <PlaylistThumbnail
                coverUrl={hasCustomPreview ? draftCoverUrl ?? undefined : playlist?.coverUrl}
                customCover={hasCustomPreview}
                trackCoverUrls={mode === 'edit' ? playlistTrackCovers : []}
                className={styles.previewThumb}
              />
              <span className={styles.previewOverlay} aria-hidden="true">
                <Camera size={16} strokeWidth={1.7} />
                <span>{isReadingImage ? 'Loading…' : 'Change'}</span>
              </span>
            </button>

            <div className={styles.coverControls}>
              <span className={styles.coverHint}>
                Square thumbnail · shown on playlist cards
              </span>
              <div className={styles.coverBtnRow}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isReadingImage}
                >
                  <ImagePlus size={14} strokeWidth={1.6} />
                  <span>{isReadingImage ? 'Processing…' : 'Upload photo'}</span>
                </button>
                {hasCustomPreview && (
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    onClick={() => {
                      setDraftCoverUrl(null);
                      setResetRequested(true);
                      setImageError(null);
                    }}
                  >
                    <RotateCcw size={13} strokeWidth={1.6} />
                    <span>Auto</span>
                  </button>
                )}
              </div>
              {imageError && <p className={styles.errorText}>{imageError}</p>}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className={styles.hiddenInput}
              onChange={(e) => void handleImageUpload(e)}
              tabIndex={-1}
            />
          </div>

          {/* Quick Pick from Track Artwork */}
          {candidateCovers.length > 0 && (
            <div className={styles.pickerSection}>
              <span className={styles.fieldLabel}>Or pick cover from library</span>
              <div className={styles.coverStrip} role="list">
                {candidateCovers.map((item) => {
                  const selected = hasCustomPreview && draftCoverUrl === item.url;
                  return (
                    <button
                      key={item.url}
                      type="button"
                      role="listitem"
                      className={`${styles.coverChoice} ${
                        selected ? styles.coverChoiceActive : ''
                      }`}
                      onClick={() => {
                        setDraftCoverUrl(item.url);
                        setResetRequested(false);
                        setImageError(null);
                      }}
                      aria-label={`Use cover from ${item.label}`}
                      aria-pressed={selected}
                    >
                      <img
                        src={item.url}
                        alt=""
                        className={styles.coverChoiceImg}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                      />
                      {selected && (
                        <span className={styles.coverChoiceCheck} aria-hidden="true">
                          <Check size={12} strokeWidth={2.2} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Playlist Name & Description Fields */}
          <div className={styles.fieldGroup}>
            <label htmlFor={nameInputId} className={styles.fieldLabel}>
              Name
            </label>
            <input
              id={nameInputId}
              type="text"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              placeholder="e.g. Midnight Drive"
              maxLength={60}
              required={mode === 'edit'}
              autoFocus
              className={styles.textInput}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor={descInputId} className={styles.fieldLabel}>
              Description
            </label>
            <input
              id={descInputId}
              type="text"
              value={description}
              onChange={(e) => setDescription(e.currentTarget.value)}
              placeholder="Optional mood or note"
              maxLength={120}
              className={styles.textInput}
            />
          </div>

          {/* Footer: Safe Delete on left (edit mode) + Cancel / Save on right */}
          <div className={styles.footer}>
            {mode === 'edit' && playlist && !playlist.isSystem && onDelete ? (
              <div className={styles.deleteGroup}>
                {confirmDelete ? (
                  <>
                    <span id={deleteHintId} className={styles.deleteWarnText}>
                      Delete permanently?
                    </span>
                    <button
                      type="button"
                      className={styles.deleteConfirmBtn}
                      aria-describedby={deleteHintId}
                      onClick={() => {
                        onDelete(playlist.id);
                        onClose();
                      }}
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={styles.deleteTriggerBtn}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 size={14} strokeWidth={1.6} />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            ) : (
              <span />
            )}

            <div className={styles.submitRow}>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => dialogRef.current?.close()}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.primaryBtn}
                disabled={isReadingImage || (mode === 'edit' && !name.trim())}
              >
                {mode === 'create' ? 'Create' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      </dialog>
    );
  }
);
