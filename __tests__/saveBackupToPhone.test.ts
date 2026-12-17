/** Saving a backup in a folder on the phone: picked once, asked again only when it stops working. */
import * as settingsRepo from '../src/db/repositories/settingsRepository';
import { saveBackupToPhone } from '../src/utils/protocolBackup.native';

const mockCreateFile = jest.fn();
const mockPickFolder = jest.fn();
const mockWrite = jest.fn();
const mockDelete = jest.fn(async () => undefined);

jest.mock('expo-file-system/legacy', () => ({
  EncodingType: { UTF8: 'utf8' },
  writeAsStringAsync: (...args: unknown[]) => mockWrite(...args),
  deleteAsync: (...args: unknown[]) => mockDelete(...(args as [])),
  StorageAccessFramework: {
    createFileAsync: (...args: unknown[]) => mockCreateFile(...args),
    requestDirectoryPermissionsAsync: () => mockPickFolder(),
  },
}));
jest.mock('expo-sharing', () => ({}));
jest.mock('../src/db/client', () => ({
  getDatabase: jest.fn(async () => ({})),
  withDbWriteLock: (fn: () => Promise<unknown>) => fn(),
}));
jest.mock('../src/db/export', () => ({
  exportProtocolBundle: jest.fn(async () => ({})),
  serializeBundle: () => '{"backup":true}',
}));
jest.mock('../src/db/repositories/settingsRepository', () => ({
  getSetting: jest.fn(),
  setSetting: jest.fn(async () => undefined),
}));

describe('saveBackupToPhone', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockCreateFile.mockImplementation(async (folder: string) => `${folder}/file`);
    mockWrite.mockResolvedValue(undefined);
    mockPickFolder.mockResolvedValue({ granted: true, directoryUri: 'content://picked' });
  });

  it('asks for a folder the first time and remembers it', async () => {
    (settingsRepo.getSetting as jest.Mock).mockResolvedValue(null);
    await expect(saveBackupToPhone()).resolves.toBe(true);
    expect(mockWrite.mock.calls[0].slice(0, 2)).toEqual(['content://picked/file', '{"backup":true}']);
    expect(settingsRepo.setSetting).toHaveBeenCalledWith({}, 'backup_folder_uri', 'content://picked');
  });

  it('then saves there without asking', async () => {
    (settingsRepo.getSetting as jest.Mock).mockResolvedValue('content://known');
    await expect(saveBackupToPhone()).resolves.toBe(true);
    expect(mockPickFolder).not.toHaveBeenCalled();
    expect(mockCreateFile.mock.calls[0][0]).toBe('content://known');
  });

  it('asks again when the folder is gone, leaving no half-written file', async () => {
    (settingsRepo.getSetting as jest.Mock).mockResolvedValue('content://known');
    mockWrite.mockRejectedValueOnce(new Error('gone'));
    await expect(saveBackupToPhone()).resolves.toBe(true);
    expect(mockDelete).toHaveBeenCalledWith('content://known/file', { idempotent: true });
    expect(mockPickFolder).toHaveBeenCalledTimes(1);
  });

  it('saves nothing when the picker is closed', async () => {
    (settingsRepo.getSetting as jest.Mock).mockResolvedValue(null);
    mockPickFolder.mockResolvedValue({ granted: false });
    await expect(saveBackupToPhone()).resolves.toBe(false);
    expect(mockCreateFile).not.toHaveBeenCalled();
  });
});
