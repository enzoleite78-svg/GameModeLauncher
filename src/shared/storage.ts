// O inventário expõe só rótulos e identificadores descartáveis. Caminhos ficam no processo principal.
export type Disk = { label:string; free:number; total:number };
export const lowSpace = (disk:Disk, threshold:number) => disk.total>0 && disk.free*100 < disk.total*threshold;
export type StorageRow = { id:string; title:string; bytes:number; count:number };
export type StorageReport = {
  disks:Disk[]; cache:StorageRow; thumbs:StorageRow; art:number; manuals:number;
  captures:(StorageRow & { shots:StorageRow[] })[];
  backups:(StorageRow & { old:StorageRow })[];
  games:(StorageRow & { unplayed:boolean })[];
  partial:boolean;
};
export type StorageReview = StorageRow & { steam:boolean };
