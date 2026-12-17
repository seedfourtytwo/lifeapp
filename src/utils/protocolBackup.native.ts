import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { i18n } from '../i18n';
import {
  exportProtocolBundle,
  importProtocolBundle,
  serializeBundle,
} from '../db/export';
import { getDatabase } from '../db/client';
import { withGuardedWrite } from '../db/dataGeneration';
import * as settingsRepo from '../db/repositories/settingsRepository';
import { APP_SETTING_KEYS } from '../protocol/appSettings';
import { protocolBackupFileName } from './protocolBackupFileName';
import type { ExportBackupResult } from './protocolBackupResult';

type DocumentPickerModule = typeof import('expo-document-picker');

export type { ExportBackupResult };

/** Expo Modules (new architecture) — not present on React Native NativeModules. */
export function isImportBackupAvailable(): boolean {
  return requireOptionalNativeModule('ExpoDocumentPicker') != null;
}

async function getDocumentPicker(): Promise<DocumentPickerModule> {
  if (!isImportBackupAvailable()) {
    throw new Error(i18n.t('settings:data.importRebuildRequiredBody'));
  }

  return import('expo-document-picker');
}

/**
 * Same path as note share: a real file + system share sheet.
 * `text/plain` is required so Android shows the app chooser (Proton Drive,
 * Files, …) instead of the “Use this folder” picker.
 */
async function shareBackupFile(json: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error(i18n.t('settings:data.couldNotAccessStorage'));
  }

  const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!directory) {
    throw new Error(i18n.t('settings:data.couldNotAccessStorage'));
  }

  const path = `${directory}${protocolBackupFileName()}`;
  await FileSystem.deleteAsync(path, { idempotent: true });
  await FileSystem.writeAsStringAsync(path, json, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const fileUrl = path.startsWith('file:') ? path : `file://${path}`;
  await Sharing.shareAsync(fileUrl, {
    mimeType: 'text/plain',
    dialogTitle: i18n.t('settings:data.exportShareTitle'),
    UTI: 'public.plain-text',
  });
}

export async function exportBackupToFile(): Promise<ExportBackupResult> {
  const bundle = await exportProtocolBundle();
  const json = serializeBundle(bundle);
  await shareBackupFile(json);
  return 'shared';
}

/** Android's folder access; iOS saves through the share sheet's own "Save to Files". */
export function canSaveBackupToPhone(): boolean {
  return Platform.OS === 'android';
}

async function writeBackupInto(folderUri: string, json: string): Promise<void> {
  const { StorageAccessFramework } = FileSystem;
  // Android adds the extension itself, from the type.
  const name = protocolBackupFileName().replace(/\.json$/, '');
  const uri = await StorageAccessFramework.createFileAsync(folderUri, name, 'application/json');
  try {
    await FileSystem.writeAsStringAsync(uri, json, { encoding: FileSystem.EncodingType.UTF8 });
  } catch (error) {
    // Half a backup is worse than none: it looks like one.
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Save a backup in a folder on the phone. The folder is picked once and
 * remembered; it is asked for again when it can no longer be written to.
 * False when the picker was closed.
 */
export async function saveBackupToPhone(): Promise<boolean> {
  const json = serializeBundle(await exportProtocolBundle());
  const db = await getDatabase();
  const known = await settingsRepo.getSetting(db, APP_SETTING_KEYS.backupFolderUri);
  if (known) {
    try {
      await writeBackupInto(known, json);
      return true;
    } catch (error) {
      console.warn('The saved backup folder is not usable any more', error);
    }
  }

  const picked = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!picked.granted) return false;
  await writeBackupInto(picked.directoryUri, json);
  // The backup is written: failing to remember the folder only means asking again.
  await withGuardedWrite('protocol', () =>
    settingsRepo.setSetting(db, APP_SETTING_KEYS.backupFolderUri, picked.directoryUri),
  ).catch((error: unknown) => console.warn('Backup folder not remembered', error));
  return true;
}

export async function importBackupFromFile(): Promise<boolean> {
  const DocumentPicker = await getDocumentPicker();
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets?.[0]?.uri) {
    return false;
  }

  const json = await FileSystem.readAsStringAsync(result.assets[0].uri);
  const raw: unknown = JSON.parse(json);
  await importProtocolBundle(raw);
  return true;
}
