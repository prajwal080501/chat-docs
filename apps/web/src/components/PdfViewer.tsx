"use client";

export default function PdfViewer({
  spaceId,
  docId,
  docName,
  page = null,
  onClose,
}: {
  spaceId: string;
  docId: string;
  docName: string;
  /** Open at this page (browser PDF viewers honour the #page= fragment). */
  page?: number | null;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-lg w-full max-w-4xl h-[85vh] flex flex-col">
        <div className="flex justify-between items-center p-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-900 truncate">
            {docName}
            {page ? <span className="ml-2 text-sm font-normal text-gray-500">Page {page}</span> : null}
          </h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
          >
            &times;
          </button>
        </div>
        <div className="flex-1">
          <iframe
            key={`${docId}-${page ?? ""}`}
            src={`/api/spaces/${spaceId}/documents/${docId}${page ? `#page=${page}` : ""}`}
            className="w-full h-full"
            title={docName}
          />
        </div>
      </div>
    </div>
  );
}
