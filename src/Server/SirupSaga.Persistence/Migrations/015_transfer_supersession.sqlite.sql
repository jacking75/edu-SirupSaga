CREATE TABLE CharacterTransferSupersessions (
 TransferId TEXT PRIMARY KEY REFERENCES CharacterTransfers(TransferId),
 AdmissionId TEXT NOT NULL REFERENCES ChannelAdmissions(AdmissionId),
 OwnerEpoch INTEGER NOT NULL CHECK(OwnerEpoch>0),
 RouteEpoch INTEGER NOT NULL CHECK(RouteEpoch>0),
 CreatedAt INTEGER NOT NULL
);
