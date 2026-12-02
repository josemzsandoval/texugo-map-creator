/** Theme and language, for the navy top bars of the home page and the editor. */
import { Moon, Sun } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { LANGUAGES, currentLanguage, setLanguage } from '@/i18n';
import { useTheme } from '@/theme';

export function SettingsMenu() {
  const { t, i18n } = useTranslation();
  const [theme, setTheme] = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="!text-admin-nav-fg hover:!bg-white/10"
          aria-label={t('Settings')}
        >
          {theme === 'dark' ? (
            <Moon aria-hidden className="h-4 w-4" />
          ) : (
            <Sun aria-hidden className="h-4 w-4" />
          )}
          <span className="uppercase">{currentLanguage()}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{t('Theme')}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => setTheme('light')}>{t('Light')}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme('dark')}>{t('Dark')}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('Language')}</DropdownMenuLabel>
        {LANGUAGES.map((l) => (
          <DropdownMenuItem key={l.value} onSelect={() => setLanguage(l.value)}>
            {l.label}
            {i18n.language === l.value ? ' ✓' : ''}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
