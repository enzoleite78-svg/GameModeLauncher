// Manifesto de conferência local. As somas são publicadas pelo Libretro e não representam arquivos de BIOS.
export interface BiosSpec {
  label: string;
  file: string;
  md5: readonly string[];
  required: boolean;
  anyBin?: boolean;
}
export interface BiosResult { label: string; file: string; required: boolean; state: 'ok' | 'missing' | 'different' }

const entry = (file: string, md5: string, required: boolean, label = file): BiosSpec => ({ file, md5: [md5], required, label });
export const BIOS: Readonly<Record<string, readonly BiosSpec[]>> = {
  // https://docs.libretro.com/library/beetle_psx/#bios (por região quando se usa BIOS externa)
  ps1: [
    entry('scph5500.bin', '8dd7d5296a650fac7319bce665a6a53c', true, 'Japão'),
    entry('scph5501.bin', '490f666e1afb15b7362b406ed1cea246', true, 'América do Norte'),
    entry('scph5502.bin', '32736f17079d0b2b7024407c39bd3050', true, 'Europa'),
  ],
  // https://docs.libretro.com/library/lrps2/#bios e https://github.com/libretro/libretro-database/blob/master/dat/System.dat
  // O LRPS2 aceita nomes diferentes. Estas são revisões de referência da base oficial.
  ps2: [{ label: 'BIOS do PS2', file: 'pcsx2/bios/*.bin', required: true, anyBin: true, md5: [
    '0eee5d1c779aa50e94edd168b4ebf42e', 'd333558cc14561c1fdc334c75d5f37b7', 'dc752f160044f2ed5fc1f4964db2a095',
    '5b1ba4bb914406fae75ab8e38901684d', '929a14baca1776b00869f983aa6e14d2', '573f7d4a430c32b3cc0fd0c41e104bbd',
  ] }],
  // https://docs.libretro.com/library/beetle_saturn/#bios
  saturn: [
    entry('sega_101.bin', '85ec9ca47d8f6807718151cbcca8b964', true, 'Japão'),
    entry('mpr-17933.bin', '3240872c70984b6cbfda1586cab68dbe', true, 'América do Norte e Europa'),
  ],
  // https://docs.libretro.com/library/flycast/#bios
  dc: [entry('dc/dc_boot.bin', 'e10c53c2f8b90bab96ead2d368858623', false)],
  // https://docs.libretro.com/library/mgba/#bios
  gba: [entry('gba_bios.bin', 'a860e8c0b6d573d191e4ec7db1b1e4f6', false)],
  // https://docs.libretro.com/library/melonds_ds/#bios (firmware.bin varia e não tem MD5 de referência)
  nds: [
    entry('bios7.bin', 'df692a80a5b1bc90728bc3dfc76cd948', false),
    entry('bios9.bin', 'a392174eb3e572fed6447e956bde4b25', false),
  ],
  // https://docs.libretro.com/library/beetle_pce_fast/#bios (apenas para CD)
  pce: [entry('syscard3.pce', '38179df8f4ac870017db21ebcbf53114', true)],
};
