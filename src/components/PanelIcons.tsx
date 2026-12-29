import { SvgIcon, SvgIconProps } from "@mui/material";
import { ReactNode } from "react";

/**
 * line icons of the panel, drawn in the color of the text (24 x 24, stroke 1.8)
 *
 * @author deprojected
 * @since 18.12.2026
 */
const LineIcon = (props: SvgIconProps & { children: ReactNode }) => {
    const { children, sx, ...rest } = props;
    return (
        <SvgIcon {...rest} sx={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', ...sx }}>
            {children}
        </SvgIcon>
    );
};

export const ViewIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></LineIcon>
);

export const StyleIcon = (props: SvgIconProps) => (
    <LineIcon {...props}>
        <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2z" />
        <circle cx="7.5" cy="11.5" r="1.2" /><circle cx="10" cy="7.5" r="1.2" /><circle cx="15" cy="7.8" r="1.2" />
    </LineIcon>
);

export const ContentIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M12 3 2 8l10 5 10-5-10-5z" /><path d="m2 12.5 10 5 10-5" /><path d="m2 17 10 5 10-5" /></LineIcon>
);

export const ToolsIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><circle cx="9" cy="12" r="6.5" /><circle cx="15" cy="12" r="6.5" /></LineIcon>
);

export const CaptureIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4-2.5z" /></LineIcon>
);

export const HelpIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14" /><path d="M12 17h.01" /></LineIcon>
);

export const CenterIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><circle cx="12" cy="12" r="7" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></LineIcon>
);

export const ZoomFullIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><circle cx="12" cy="12" r="5" /><path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5" /></LineIcon>
);

export const ScreenshotIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></LineIcon>
);

export const FoldIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="m15 6-6 6 6 6" /></LineIcon>
);

export const UnfoldIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="m9 6 6 6-6 6" /></LineIcon>
);

export const EyeIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></LineIcon>
);

export const EyeOffIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><path d="M4 4l16 16" /></LineIcon>
);

export const ChevronRightIcon = UnfoldIcon;

export const ChevronDownIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="m6 9 6 6 6-6" /></LineIcon>
);

export const BackIcon = FoldIcon;

export const ResetIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4h4" /></LineIcon>
);

export const DownloadIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" /><path d="M5 20h14" /></LineIcon>
);

export const MoreIcon = (props: SvgIconProps) => (
    <LineIcon {...props}><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} /></LineIcon>
);
