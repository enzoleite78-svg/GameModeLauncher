import type { Progress } from './types';

export interface StatGame {
  id:string;
  title:string;
  platform:string;
  retro:boolean;
  favorite?:boolean;
  franchise?:string;
  genre?:string;
  studio?:string;
  steamMinutes?:number;
  progress?:Progress;
  sessions:readonly {start:number;end:number}[];
}
export interface AchievementCount { unlocked:number; total:number; games:number }
export interface StatBar { label:string; ms:number }
export interface Recap {
  label:string;
  ms:number;
  pc:number;
  retro:number;
  sessions:number;
  days:number;
  games:number;
  firstSeen:number;
  finishedNow:number;
  favorite?:string;
  top:StatBar[];
  platforms:StatBar[];
  genres:StatBar[];
  studios:StatBar[];
  franchises:StatBar[];
}
export interface StatisticsReport {
  weeks:StatBar[];
  months:StatBar[];
  totals:{pc:number;retro:number;steamMinutes:number};
  top:StatBar[];
  streak:number;
  backlog:{finished:number; abandoned:number; queued:number};
  monthly?:Recap;
  yearly?:Recap;
  achievements:{steam:AchievementCount;retro:AchievementCount};
}
