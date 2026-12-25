CREATE TABLE CharacterTransferSupersessions (
 TransferId CHAR(32) PRIMARY KEY,
 AdmissionId CHAR(32) NOT NULL,
 OwnerEpoch BIGINT NOT NULL CHECK(OwnerEpoch>0),
 RouteEpoch BIGINT NOT NULL CHECK(RouteEpoch>0),
 CreatedAt BIGINT NOT NULL,
 FOREIGN KEY(TransferId) REFERENCES CharacterTransfers(TransferId),
 FOREIGN KEY(AdmissionId) REFERENCES ChannelAdmissions(AdmissionId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
