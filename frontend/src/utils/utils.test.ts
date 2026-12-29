import { describe, expect, it } from 'vitest';
import {
  decodeGuestUrlToPath,
  decodeUrlToPath,
  encodeGuestPathToUrl,
  encodePathToUrl,
  getRelativeUrlPath,
  isGuestRecycleBinRoute,
  updateGuestRecycleBinSearch,
} from './utils';

describe('file path URL encoding', () => {
  it('round-trips reserved filesystem characters without creating fragments or queries', () => {
    const path = '/folder #1/file?name%.txt';
    const encoded = encodePathToUrl(path);

    expect(encoded).toBe('/folder%20%231/file%3Fname%25.txt');
    expect(encoded).not.toContain('#');
    expect(encoded).not.toContain('?');
    expect(decodeUrlToPath(encoded)).toBe(path);
  });

  it('preserves literal percent sequences in filenames', () => {
    const literalPath = '/folder/report%20final.txt';
    const encoded = encodePathToUrl(literalPath);
    expect(encoded).toBe('/folder/report%2520final.txt');
    expect(decodeUrlToPath(encoded)).toBe(literalPath);

    const literalSlash = '/folder/report%2Ffinal.txt';
    expect(encodePathToUrl(literalSlash)).toBe('/folder/report%252Ffinal.txt');
    expect(decodeUrlToPath(encodePathToUrl(literalSlash))).toBe(literalSlash);
  });

  it('preserves the virtual recycle-bin alias and nested paths', () => {
    expect(encodePathToUrl('/.cloud_delete')).toBe('/recycle_bin');
    expect(decodeUrlToPath('/recycle_bin')).toBe('/.cloud_delete');
    expect(decodeUrlToPath('/recycle_bin/folder%231')).toBe('/.cloud_delete/folder#1');
  });

  it('treats malformed percent sequences literally instead of throwing', () => {
    expect(decodeUrlToPath('/broken%ZZ/file%E0%A4%A')).toBe('/broken%ZZ/file%E0%A4%A');
  });

  it('keeps guest recycle_bin names literal while retaining owner aliases', () => {
    expect(encodeGuestPathToUrl('/recycle_bin')).toBe('/recycle_bin');
    expect(decodeGuestUrlToPath('/recycle_bin')).toBe('/recycle_bin');
    expect(decodeGuestUrlToPath('/recycle_bin/folder')).toBe('/recycle_bin/folder');
    expect(decodeUrlToPath('/recycle_bin')).toBe('/.cloud_delete');
  });

  it('round-trips literal guest percent and slash sequences', () => {
    const literal = '/folder/report%2Ffinal #1.txt';
    const encoded = encodeGuestPathToUrl(literal);

    expect(encoded).toBe('/folder/report%252Ffinal%20%231.txt');
    expect(decodeGuestUrlToPath(encoded)).toBe(literal);
  });

  it('keeps a literal .cloud_delete guest path separate from an actual bin share', () => {
    expect(encodeGuestPathToUrl('/.cloud_delete')).toBe('/.cloud_delete');
    expect(decodeGuestUrlToPath('/.cloud_delete')).toBe('/.cloud_delete');
    expect(decodeGuestUrlToPath('/.cloud_delete/recycle_bin')).toBe('/.cloud_delete/recycle_bin');

    expect(encodeGuestPathToUrl('/', true)).toBe('/.cloud_delete');
    expect(encodeGuestPathToUrl('/deleted/recycle_bin', true)).toBe('/.cloud_delete/deleted/recycle_bin');
    expect(decodeGuestUrlToPath('/.cloud_delete', { stripVirtualBinPrefix: true })).toBe('/');
    expect(decodeGuestUrlToPath('/.cloud_delete/recycle_bin', { stripVirtualBinPrefix: true })).toBe('/recycle_bin');
  });

  it('uses an explicit query flag for actual bin shares without disturbing other parameters', () => {
    expect(isGuestRecycleBinRoute('?share_bin=1')).toBe(true);
    expect(isGuestRecycleBinRoute('?share_bin=0')).toBe(false);
    expect(updateGuestRecycleBinSearch('?share_id=abc', true)).toBe('?share_id=abc&share_bin=1');
    expect(updateGuestRecycleBinSearch('?share_id=abc&share_bin=1', false)).toBe('?share_id=abc');
    expect(updateGuestRecycleBinSearch('?share_id=abc', false)).toBe('?share_id=abc');
    expect(updateGuestRecycleBinSearch('share_bin=1', true)).toBe('?share_bin=1');
  });

  it('extracts guest route paths without decoding or changing literal names', () => {
    expect(getRelativeUrlPath('/share/abc/home', '/share/abc/home')).toBe('/');
    expect(getRelativeUrlPath('/share/abc/home/recycle_bin', '/share/abc/home')).toBe('/recycle_bin');
    expect(getRelativeUrlPath('/share/abc/home/%252F%2520', '/share/abc/home')).toBe('/%252F%2520');
  });
});
