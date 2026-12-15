import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Autocomplete from '@mui/material/Autocomplete'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import { tidyCategories } from '../../lib/resolutions/categories'
import type { ResolutionInput } from '../../lib/resolutions/db'

/**
 * Adding and editing, in one form. Mounted fresh each time it opens, so
 * the fields can start from what they are given and never be synced.
 */
export default function ResolutionDialog({
  heading,
  initial,
  known,
  onSave,
  onClose,
  onDelete,
}: {
  heading: string
  initial: ResolutionInput
  /** Categories already in use, to pick from. */
  known: string[]
  onSave(input: ResolutionInput): void
  onClose(): void
  onDelete?(): void
}) {
  const { t } = useTranslation()
  const [title, setTitle] = useState(initial.title)
  const [why, setWhy] = useState(initial.why ?? '')
  const [target, setTarget] = useState(String(initial.target))

  const [categories, setCategories] = useState(initial.categories)
  // Typed but not yet turned into a chip; saved along with the rest.
  const [typing, setTyping] = useState('')

  const titleInput = useRef<HTMLInputElement>(null)
  const times = Number(target)
  const valid = title.trim() !== '' && times >= 0.01 && times < 1e10

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      // autoFocus loses to the dialog's own focus trap; asking once it
      // has finished opening does not.
      TransitionProps={{ onEntered: () => titleInput.current?.focus() }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          onSave({
            title,
            why,
            target: times,
            categories: tidyCategories([...categories, typing], known),
          })
        }}
      >
        <DialogTitle>{heading}</DialogTitle>
        <DialogContent>
          <Stack sx={{ gap: 2, pt: 1 }}>
            <TextField
              inputRef={titleInput}
              fullWidth
              size="small"
              label={t('resolutions.titleField')}
              value={title}
              inputProps={{ maxLength: 300 }}
              onChange={(event) => setTitle(event.target.value)}
            />
            <TextField
              fullWidth
              size="small"
              type="number"
              label={t('resolutions.targetField')}
              helperText={t('resolutions.targetHint')}
              value={target}
              inputProps={{ min: 0.01, step: 'any' }}
              onChange={(event) => setTarget(event.target.value)}
            />
            <Autocomplete
              multiple
              freeSolo
              size="small"
              options={known}
              filterSelectedOptions
              value={categories}
              inputValue={typing}
              onChange={(_event, value) => setCategories(tidyCategories(value, known))}
              onInputChange={(_event, value, reason) => {
                // Leaving the field would otherwise throw away a name
                // typed without pressing Enter.
                if (reason !== 'blur') setTyping(value)
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('resolutions.categoriesField')}
                  helperText={t('resolutions.categoriesHint')}
                />
              )}
            />
            <TextField
              fullWidth
              multiline
              minRows={2}
              size="small"
              label={t('resolutions.whyField')}
              helperText={t('resolutions.whyHint')}
              value={why}
              inputProps={{ maxLength: 1000 }}
              onChange={(event) => setWhy(event.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          {onDelete && (
            <Button color="error" onClick={onDelete} sx={{ mr: 'auto' }}>
              {t('resolutions.delete')}
            </Button>
          )}
          <Button onClick={onClose}>{t('resolutions.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!valid}>
            {t('resolutions.save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
