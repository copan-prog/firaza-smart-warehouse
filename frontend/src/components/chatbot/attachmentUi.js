import { FileSpreadsheet, FileText, Image as ImageIcon } from 'lucide-react';

const ATTACHMENT_ICON_BY_KIND = {
  spreadsheet: FileSpreadsheet,
  image: ImageIcon,
  pdf: FileText,
  txt: FileText,
};

export function getAttachmentIcon(kind) {
  return ATTACHMENT_ICON_BY_KIND[kind] ?? FileText;
}

export function revokeAttachmentPreviews(attachments = []) {
  for (const item of attachments) {
    if (item?.previewUrl) {
      URL.revokeObjectURL(item.previewUrl);
    }
  }
}

