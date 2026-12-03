import type { IconProps } from '@mingcute/react';
import type { ComponentType } from 'react';
import { AddRegular } from '@mingcute/react/core-regular/add';
import { ArtboardRegular } from '@mingcute/react/core-regular/artboard';
import { ArrowDownRegular } from '@mingcute/react/core-regular/arrow-down';
import { ArrowLeftRegular } from '@mingcute/react/core-regular/arrow-left';
import { ArrowRightRegular } from '@mingcute/react/core-regular/arrow-right';
import { ArrowUpRegular } from '@mingcute/react/core-regular/arrow-up';
import { BookRegular } from '@mingcute/react/core-regular/book';
import { CameraRegular } from '@mingcute/react/core-regular/camera';
import { CloseRegular } from '@mingcute/react/core-regular/close';
import { ClockRegular } from '@mingcute/react/core-regular/clock';
import { DeleteRegular } from '@mingcute/react/core-regular/delete';
import { DownloadRegular } from '@mingcute/react/core-regular/download';
import { EditRegular } from '@mingcute/react/core-regular/edit';
import { EyeRegular } from '@mingcute/react/core-regular/eye';
import { FileMusicRegular } from '@mingcute/react/core-regular/file-music';
import { FileRegular } from '@mingcute/react/core-regular/file';
import { FilmRegular } from '@mingcute/react/core-regular/film';
import { FolderOpenRegular } from '@mingcute/react/core-regular/folder-open';
import { GridRegular } from '@mingcute/react/core-regular/grid';
import { Home2Regular } from '@mingcute/react/core-regular/home-2';
import { LayoutGridRegular } from '@mingcute/react/core-regular/layout-grid';
import { LinkRegular } from '@mingcute/react/core-regular/link';
import { MenuRegular } from '@mingcute/react/core-regular/menu';
import { Message1Regular } from '@mingcute/react/core-regular/message-1';
import { MicRegular } from '@mingcute/react/core-regular/mic';
import { More1Regular } from '@mingcute/react/core-regular/more-1';
import { PlayRegular } from '@mingcute/react/core-regular/play';
import { Refresh1Regular } from '@mingcute/react/core-regular/refresh-1';
import { SearchRegular } from '@mingcute/react/core-regular/search';
import { ScissorsRegular } from '@mingcute/react/core-regular/scissors';
import { Settings1Regular } from '@mingcute/react/core-regular/settings-1';
import { User1Regular } from '@mingcute/react/core-regular/user-1';
import { VideoRegular } from '@mingcute/react/core-regular/video';
import { VoiceRegular } from '@mingcute/react/core-regular/voice';

export type WorkspaceIconComponent = ComponentType<IconProps>;

export const WorkspaceAddIcon = AddRegular;
export const WorkspaceArtboardIcon = ArtboardRegular;
export const WorkspaceArrowDownIcon = ArrowDownRegular;
export const WorkspaceArrowLeftIcon = ArrowLeftRegular;
export const WorkspaceArrowRightIcon = ArrowRightRegular;
export const WorkspaceArrowUpIcon = ArrowUpRegular;
export const WorkspaceAudioIcon = FileMusicRegular;
export const WorkspaceBookIcon = BookRegular;
export const WorkspaceCameraIcon = CameraRegular;
export const WorkspaceCharacterIcon = User1Regular;
export const WorkspaceCloseIcon = CloseRegular;
export const WorkspaceClockIcon = ClockRegular;
export const WorkspaceDeleteIcon = DeleteRegular;
export const WorkspaceDownloadIcon = DownloadRegular;
export const WorkspaceEditIcon = EditRegular;
export const WorkspaceEyeIcon = EyeRegular;
export const WorkspaceFileIcon = FileRegular;
export const WorkspaceFilmIcon = FilmRegular;
export const WorkspaceFolderIcon = FolderOpenRegular;
export const WorkspaceGridIcon = GridRegular;
export const WorkspaceHomeIcon = Home2Regular;
export const WorkspaceImagesIcon = LayoutGridRegular;
export const WorkspaceLayersIcon = LayoutGridRegular;
export const WorkspaceLinkIcon = LinkRegular;
export const WorkspaceMenuIcon = MenuRegular;
export const WorkspaceMessageIcon = Message1Regular;
export const WorkspaceMicIcon = MicRegular;
export const WorkspaceMoreIcon = More1Regular;
export const WorkspacePlayIcon = PlayRegular;
export const WorkspaceRefreshIcon = Refresh1Regular;
export const WorkspaceSearchIcon = SearchRegular;
export const WorkspaceScissorsIcon = ScissorsRegular;
export const WorkspaceSettingsIcon = Settings1Regular;
export const WorkspaceTableIcon = GridRegular;
export const WorkspaceVideoIcon = VideoRegular;
export const WorkspaceVoiceIcon = VoiceRegular;

type CustomIconProps = IconProps;

export function StudioFilmIcon({ size = 32, ...props }: CustomIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} fill="none" {...props}>
      <rect x="7" y="8" width="34" height="32" rx="6" stroke="currentColor" strokeWidth="1.6" />
      <path d="M15 8v32M33 8v32M7 16h8M33 16h8M7 32h8M33 32h8" stroke="currentColor" strokeWidth="1.35" />
      <path d="m21 17 12 7-12 7V17Z" fill="currentColor" />
    </svg>
  );
}

export function StudioShotIcon({ size = 32, ...props }: CustomIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} fill="none" {...props}>
      <rect x="7" y="8" width="34" height="32" rx="6" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7 19h34M19 8v32" stroke="currentColor" strokeWidth="1.35" />
      <path d="m26 24 8-4v8l-8-4Z" fill="currentColor" />
    </svg>
  );
}

export function StudioCharacterIcon({ size = 32, ...props }: CustomIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} fill="none" {...props}>
      <circle cx="24" cy="17" r="7" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 40c1.6-8.4 6.2-12 14-12s12.4 3.6 14 12" stroke="currentColor" strokeWidth="1.6" />
      <path d="M21 17h.01M27 17h.01M21.5 21c1.6 1 3.4 1 5 0" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function StudioSceneIcon({ size = 32, ...props }: CustomIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} fill="none" {...props}>
      <rect x="7" y="8" width="34" height="32" rx="6" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="32" cy="17" r="2.4" stroke="currentColor" strokeWidth="1.3" />
      <path d="m11 35 9-10 6 6 5-5 6 9" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function StudioLensIcon({ size = 32, ...props }: CustomIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} fill="none" {...props}>
      <circle cx="24" cy="24" r="15" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="24" cy="24" r="8.5" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="24" cy="24" r="2.8" fill="currentColor" />
      <path d="M24 9V5M39 24h4M24 39v4M9 24H5" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function StudioAICoreIcon({ size = 32, ...props }: CustomIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} fill="none" {...props}>
      <path
        d="M33.7 13.1c-2.6-3.7-7.1-5.6-11.5-4.8-6.2 1-10.6 6.4-9.8 12.5.8 6 6.3 10.2 12.1 9.1 4.8-.9 7.7-5.4 6.2-9.4-1.1-3-4.6-4.4-7.3-2.6-2.2 1.4-2.5 4.5-.6 6.2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M10.1 33.9c3.2 3.7 8.1 5.2 12.7 3.8 2.4-.7 4.5-2 6.1-3.8M34.6 29.9c2.8.1 5.2 1.1 6.8 2.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="20.8" cy="21" r="2.6" fill="currentColor" />
    </svg>
  );
}

export function StudioWaveIcon({ size = 32, ...props }: CustomIconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width={size} height={size} fill="none" {...props}>
      <path d="M7 27h5l4-13 6 23 6-30 6 20 3-8h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 37h34" stroke="currentColor" strokeWidth="1.2" opacity=".38" />
    </svg>
  );
}

// ── Legacy sidebar icons (kept for compatibility) ──

export function NavIconGrid() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 fill-none stroke-current stroke-[1.5]" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  );
}

export function NavIconFilmstrip() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 fill-none stroke-current stroke-[1.5]" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18" />
      <line x1="7" y1="2" x2="7" y2="22" />
      <line x1="17" y1="2" x2="17" y2="22" />
      <line x1="2" y1="12" x2="22" y2="12" />
      <line x1="2" y1="7" x2="7" y2="7" />
      <line x1="2" y1="17" x2="7" y2="17" />
      <line x1="17" y1="17" x2="22" y2="17" />
      <line x1="17" y1="7" x2="22" y2="7" />
    </svg>
  );
}

export function NavIconClock() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 fill-none stroke-current stroke-[1.5]" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

// ── Canvas head / RightPanel icons ──

export function ChatIcon(props: IconProps) {
  return <Message1Regular size={15} {...props} />;
}

export function ShotDetailIcon(props: IconProps) {
  return <StudioShotIcon size={15} {...props} />;
}

export function ModelConfigIcon(props: IconProps) {
  return <Settings1Regular size={15} {...props} />;
}

export function RelationIcon(props: IconProps) {
  return <LinkRegular size={15} {...props} />;
}

export function GalleryIcon(props: IconProps) {
  return <LayoutGridRegular size={15} {...props} />;
}

export function MoodBoardIcon(props: IconProps) {
  return <ArtboardRegular size={15} {...props} />;
}
