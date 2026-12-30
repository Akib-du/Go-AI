export type DocumentFormat = 'pdf' | 'docx' | 'pptx' | 'xlsx';

export type AcademicDocumentRequest = {
  title: string;
  content: string;
  format: DocumentFormat;
  language: 'en' | 'bn' | 'mixed';
};
