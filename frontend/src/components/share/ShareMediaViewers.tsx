import type { Dispatch, SetStateAction } from "react";
import type { FileInterface, ItemsResponse } from "@/api/api-file";
import VideoPlayerModalGeneric from "@/components/custom/videoPlayerModalGeneric";
import PhotoViewerModal from "@/components/custom/photoViewerModal";
import TextViewerModal from "@/components/custom/textViewerModal";
import PdfViewerModal from "@/components/custom/pdfViewerModal";
import { MusicPreviewModal } from "@/components/custom/musicPreviewModal";

interface ShareMediaViewersProps {
  selectedVideo: FileInterface | null;
  selectedPhoto: FileInterface | null;
  selectedMusic: FileInterface | null;
  selectedDocument: FileInterface | null;
  selectedPdf: FileInterface | null;
  visibleItems?: ItemsResponse;
  handlePlayerClose: (...args: [boolean, string, boolean, string, number]) => Promise<void>;
  setSelectedPhoto: Dispatch<SetStateAction<FileInterface | null>>;
  setSelectedMusic: Dispatch<SetStateAction<FileInterface | null>>;
  setSelectedDocument: Dispatch<SetStateAction<FileInterface | null>>;
  setSelectedPdf: Dispatch<SetStateAction<FileInterface | null>>;
}

export function ShareMediaViewers({
  selectedVideo,
  selectedPhoto,
  selectedMusic,
  selectedDocument,
  selectedPdf,
  visibleItems,
  handlePlayerClose,
  setSelectedPhoto,
  setSelectedMusic,
  setSelectedDocument,
  setSelectedPdf,
}: ShareMediaViewersProps) {
  return (
    <>
      {selectedVideo && (
        <VideoPlayerModalGeneric
          file={selectedVideo}
          isOpen={!!selectedVideo}
          onClose={(...args: [boolean, string, boolean, string, number]) => { void handlePlayerClose(...args); }}
        />
      )}

      {selectedPhoto && (
        <PhotoViewerModal
          initialFile={selectedPhoto}
          allItems={visibleItems?.items ?? []}
          isOpen={!!selectedPhoto}
          onClose={() => { setSelectedPhoto(null); }}
        />
      )}

      {selectedMusic && (
        <MusicPreviewModal
          file={selectedMusic}
          isOpen={!!selectedMusic}
          onClose={() => { setSelectedMusic(null); }}
        />
      )}

      {selectedDocument && (
        <TextViewerModal
          file={selectedDocument}
          isOpen={!!selectedDocument}
          onClose={() => { setSelectedDocument(null); }}
        />
      )}

      {selectedPdf && (
        <PdfViewerModal
          file={selectedPdf}
          isOpen={!!selectedPdf}
          onClose={() => { setSelectedPdf(null); }}
        />
      )}
    </>
  );
}
