// Display sizes divide the service batch so one visible page always fits in one read.
export const comparisonBatchSize = 100
export const casePageSizes = [10, 20, 50]
export const caseBatchOffset = (offset: number) => offset - (offset % comparisonBatchSize)
